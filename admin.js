
(() => {
  const config = window.ACISELBITES_CONFIG || {};
  const db = window.supabase.createClient(
    config.supabaseUrl,
    config.supabaseAnonKey
  );

  const $ = id => document.getElementById(id);
  let products = [];

  const money = value =>
    new Intl.NumberFormat("id-ID", {
      style: "currency",
      currency: "IDR",
      maximumFractionDigits: 0
    }).format(Number(value) || 0);

  const escapeHTML = value =>
    String(value ?? "").replace(/[&<>"']/g, c => ({
      "&": "&amp;",
      "<": "&lt;",
      ">": "&gt;",
      '"': "&quot;",
      "'": "&#039;"
    })[c]);

  function showMessage(id, text, error = false) {
    const el = $(id);
    el.textContent = text;
    el.style.color = error ? "#b42318" : "#287044";
  }

  function showLogin() {
    $("login-panel").hidden = false;
    $("dashboard-panel").hidden = true;
    $("logout-button").hidden = true;
  }

  function showDashboard(profile) {
    $("login-panel").hidden = true;
    $("dashboard-panel").hidden = false;
    $("logout-button").hidden = false;
    $("account-name").textContent =
      profile.display_name || "Pemilik ACISELBITES";
  }

  async function checkLogin() {
    const { data: { session } } = await db.auth.getSession();

    if (!session) {
      showLogin();
      return;
    }

    const { data: profile, error } = await db
      .from("profiles")
      .select("display_name, role")
      .eq("id", session.user.id)
      .maybeSingle();

    if (error || !profile ||
        !["owner", "admin"].includes(profile.role)) {
      await db.auth.signOut();
      showLogin();
      showMessage(
        "login-message",
        "Akun tidak memiliki akses admin.",
        true
      );
      return;
    }

    showDashboard(profile);
    await loadProducts();
  }

  async function loadProducts() {
    $("product-rows").innerHTML =
      '<tr><td colspan="5">Memuat produk...</td></tr>';

    const { data, error } = await db
      .from("products")
      .select("*")
      .order("sort_order", { ascending: true });

    if (error) {
      $("product-rows").innerHTML =
        '<tr><td colspan="5">Gagal memuat produk.</td></tr>';
      showMessage("product-message", error.message, true);
      return;
    }

    products = data || [];

    $("total-products").textContent = products.length;
    $("active-products").textContent =
      products.filter(p => p.is_active).length;
    $("out-products").textContent =
      products.filter(p => Number(p.stock) <= 0).length;

    $("product-rows").innerHTML = products.length
      ? products.map(p => `
        <tr>
          <td>${escapeHTML(p.name)}</td>
          <td>${money(p.price)}</td>
          <td>${Number(p.stock) || 0}</td>
          <td>${p.is_active ? "Aktif" : "Nonaktif"}</td>
          <td>
            <button type="button" data-edit="${escapeHTML(p.id)}">Edit</button>
            <button type="button" data-delete="${escapeHTML(p.id)}">Hapus</button>
          </td>
        </tr>
      `).join("")
      : '<tr><td colspan="5">Belum ada produk.</td></tr>';
  }

  async function uploadProductImage(file) {
    if (!file) return null;

    if (!file.type.startsWith("image/")) {
      throw new Error("File harus berupa gambar.");
    }

    if (file.size > 5 * 1024 * 1024) {
      throw new Error("Ukuran foto maksimal 5 MB.");
    }

    const extension = file.name.split(".").pop().toLowerCase();
    const fileName =
      `${Date.now()}-${crypto.randomUUID()}.${extension}`;

    const { data, error } = await db.storage
      .from("product-images")
      .upload(fileName, file, {
        cacheControl: "3600",
        upsert: false
      });

    if (error) throw error;
    return data.path;
  }

  $("product-image").addEventListener("change", event => {
    const file = event.target.files[0];
    const preview = $("image-preview");

    if (!file) {
      preview.hidden = true;
      preview.removeAttribute("src");
      return;
    }

    if (!file.type.startsWith("image/")) {
      alert("Pilih file gambar.");
      event.target.value = "";
      preview.hidden = true;
      return;
    }

    if (file.size > 5 * 1024 * 1024) {
      alert("Ukuran foto maksimal 25 MB.");
      event.target.value = "";
      preview.hidden = true;
      return;
    }

    preview.src = URL.createObjectURL(file);
    preview.hidden = false;
  });

  function resetForm() {
    $("product-form").reset();
    $("product-id").value = "";
    $("product-active").checked = true;
    $("product-order").value = "0";
    $("image-preview").hidden = true;
    $("image-preview").removeAttribute("src");
    $("save-product").textContent = "Simpan produk";
    $("save-product").disabled = false;
    $("cancel-edit").hidden = true;
  }

  $("login-form").addEventListener("submit", async event => {
    event.preventDefault();
    showMessage("login-message", "Memeriksa akun...");

    const { error } = await db.auth.signInWithPassword({
      email: $("login-email").value.trim(),
      password: $("login-password").value
    });

    if (error) {
      showMessage("login-message", error.message, true);
      return;
    }

    await checkLogin();
  });

  $("logout-button").addEventListener("click", async () => {
    await db.auth.signOut();
    products = [];
    showLogin();
    $("login-password").value = "";
  });

  $("product-form").addEventListener("submit", async event => {
    event.preventDefault();

    const id = $("product-id").value;

    const payload = {
      name: $("product-name").value.trim(),
      category: $("product-category").value,
      price: Number($("product-price").value),
      stock: Number($("product-stock").value),
      description: $("product-description").value.trim(),
      emoji: $("product-emoji").value.trim() || "🍽️",
      sort_order: Number($("product-order").value),
      is_active: $("product-active").checked
    };

    if (
      !payload.name ||
      !Number.isSafeInteger(payload.price) ||
      payload.price < 0 ||
      !Number.isSafeInteger(payload.stock) ||
      payload.stock < 0 ||
      !Number.isSafeInteger(payload.sort_order) ||
      payload.sort_order < 0
    ) {
      showMessage("product-message", "Periksa nama, harga, stok, dan urutan.", true);
      return;
    }

    $("save-product").disabled = true;

    try {
  const imageInput = $("product-image");
  const imageFile = imageInput?.files?.[0] || null;

  if (imageFile) {
      
        showMessage("product-message", "Mengunggah foto...");
        payload.image_path = await uploadProductImage(imageFile);
      }

      showMessage("product-message", "Menyimpan produk...");

      const result = id
        ? await db.from("products").update(payload).eq("id", id)
        : await db.from("products").insert(payload);

      if (result.error) throw result.error;

      showMessage("product-message", "Produk berhasil disimpan.");
      resetForm();
      await loadProducts();

    } catch (error) {
      showMessage(
        "product-message",
        "Gagal: " + error.message,
        true
      );
    } finally {
      $("save-product").disabled = false;
    }
  });

  $("product-rows").addEventListener("click", async event => {
    const edit = event.target.closest("[data-edit]");
    const remove = event.target.closest("[data-delete]");

    if (edit) {
      const p = products.find(
        item => String(item.id) === edit.dataset.edit
      );

      if (!p) return;

      $("product-id").value = p.id;
      $("product-name").value = p.name || "";
      $("product-category").value = p.category || "Makanan";
      $("product-price").value = p.price ?? 0;
      $("product-stock").value = p.stock ?? 0;
      $("product-description").value = p.description || "";
      $("product-emoji").value = p.emoji || "";
      $("product-order").value = p.sort_order ?? 0;
      $("product-active").checked = Boolean(p.is_active);
$("product-active").checked = Boolean(p.is_active);

// PREVIEW FOTO LAMA SAAT EDIT
const preview = $("image-preview");

if (p.image_path) {
  const { data } = db.storage
    .from("product-images")
    .getPublicUrl(p.image_path);

  preview.src = data.publicUrl;
  preview.hidden = false;
} else {
  preview.hidden = true;
  preview.removeAttribute("src");
}

      $("save-product").textContent = "Simpan perubahan";
      $("cancel-edit").hidden = false;
      window.scrollTo({ top: 0, behavior: "smooth" });
    }

    if (remove) {
  const p = products.find(
    item => String(item.id) === remove.dataset.delete
  );

  if (!p) return;

  if (!window.confirm(
    `Yakin ingin menghapus produk "${p.name}"?`
  )) return;

  const { error } = await db
    .from("products")
    .delete()
    .eq("id", p.id);

  if (error) {
    if (
      error.code === "23503" ||
      error.message.toLowerCase().includes("foreign key")
    ) {
      showMessage(
        "product-message",
        "Produk tidak dapat dihapus karena sudah memiliki riwayat pesanan. Silakan nonaktifkan produk.",
        true
      );
    } else {
      showMessage(
        "product-message",
        "Gagal menghapus produk: " + error.message,
        true
      );
    }
    return;
  }

  showMessage(
    "product-message",
    "Produk berhasil dihapus."
  );

  await loadProducts();
}
  });
  $("cancel-edit").addEventListener("click", resetForm);
  $("refresh-products").addEventListener("click", loadProducts);

  checkLogin();
})();
