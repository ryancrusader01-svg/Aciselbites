
(() => {
  "use strict";

  // ==========================================
  // 1. KONFIGURASI SUPABASE
  // ==========================================

  const config = window.ACISELBITES_CONFIG || {};

  if (
    !window.supabase ||
    !config.supabaseUrl ||
    !config.supabaseAnonKey
  ) {
    console.error("Konfigurasi Supabase tidak ditemukan.");
    alert("Konfigurasi Supabase belum tersedia.");
    return;
  }

  const db = window.supabase.createClient(
    config.supabaseUrl,
    config.supabaseAnonKey
  );

  const $ = id => document.getElementById(id);

  let products = [];
  let currentLogoPath = null;
  let productPreviewUrl = null;
  let logoPreviewUrl = null;

  const MAX_PRODUCT_IMAGE_SIZE = 25 * 1024 * 1024;
  const MAX_LOGO_SIZE = 5 * 1024 * 1024;

  const ALLOWED_IMAGE_TYPES = {
    "image/jpeg": "jpg",
    "image/png": "png",
    "image/webp": "webp"
  };

  // ==========================================
  // 2. FUNGSI UMUM
  // ==========================================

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

    if (!el) return;

    el.textContent = text;
    el.style.color = error ? "#b42318" : "#287044";
  }

  function getErrorMessage(error) {
    return error?.message || "Terjadi kesalahan yang tidak diketahui.";
  }

  function createFileName(file, folder = "") {
    const extension = ALLOWED_IMAGE_TYPES[file.type];

    if (!extension) {
      throw new Error("Format gambar harus JPG, PNG, atau WEBP.");
    }

    const name =
      `${Date.now()}-${crypto.randomUUID()}.${extension}`;

    return folder ? `${folder}/${name}` : name;
  }

  function revokePreview(type) {
    if (type === "product" && productPreviewUrl) {
      URL.revokeObjectURL(productPreviewUrl);
      productPreviewUrl = null;
    }

    if (type === "logo" && logoPreviewUrl) {
      URL.revokeObjectURL(logoPreviewUrl);
      logoPreviewUrl = null;
    }
  }

  function validateImage(file, maxSize) {
    if (!file) {
      throw new Error("Pilih file gambar terlebih dahulu.");
    }

    if (!Object.hasOwn(ALLOWED_IMAGE_TYPES, file.type)) {
      throw new Error("Format gambar harus JPG, PNG, atau WEBP.");
    }

    if (file.size > maxSize) {
      throw new Error(
        `Ukuran gambar maksimal ${Math.round(maxSize / 1024 / 1024)} MB.`
      );
    }
  }

  async function removeStorageFile(bucket, path) {
    if (!path) return;

    const { error } = await db.storage
      .from(bucket)
      .remove([path]);

    if (error) {
      console.warn(
        `Gagal membersihkan file ${bucket}/${path}:`,
        error.message
      );
    }
  }

  // ==========================================
  // 3. TAMPILAN LOGIN DAN DASHBOARD
  // ==========================================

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

  // ==========================================
  // 4. PEMERIKSAAN LOGIN ADMIN
  // ==========================================

  async function checkLogin() {
    try {
      const {
        data: { session },
        error: sessionError
      } = await db.auth.getSession();

      if (sessionError) throw sessionError;

      if (!session) {
        showLogin();
        return;
      }

      const { data: profile, error } = await db
        .from("profiles")
        .select("display_name, role")
        .eq("id", session.user.id)
        .maybeSingle();

      if (error) throw error;

      if (
        !profile ||
        !["owner", "admin"].includes(profile.role)
      ) {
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
      await loadStoreSettings();

    } catch (error) {
      console.error("Pemeriksaan login gagal:", error);

      showLogin();

      showMessage(
        "login-message",
        "Gagal memeriksa akun: " + getErrorMessage(error),
        true
      );
    }
  }

  // ==========================================
  // 5. MEMUAT PRODUK
  // ==========================================

  async function loadProducts() {
    $("product-rows").innerHTML =
      '<tr><td colspan="5">Memuat produk...</td></tr>';

    try {
      const { data, error } = await db
        .from("products")
        .select("*")
        .order("sort_order", { ascending: true });

      if (error) throw error;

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
              <button
                type="button"
                data-edit="${escapeHTML(p.id)}"
              >Edit</button>

              <button
                type="button"
                data-delete="${escapeHTML(p.id)}"
              >Hapus</button>
            </td>
          </tr>
        `).join("")
        : '<tr><td colspan="5">Belum ada produk.</td></tr>';

      return true;

    } catch (error) {
      console.error("Gagal memuat produk:", error);

      $("product-rows").innerHTML =
        '<tr><td colspan="5">Gagal memuat produk.</td></tr>';

      showMessage(
        "product-message",
        getErrorMessage(error),
        true
      );

      return false;
    }
  }

  // ==========================================
  // 6. UPLOAD FOTO PRODUK
  // ==========================================

  async function uploadProductImage(file) {
    if (!file) return null;

    validateImage(file, MAX_PRODUCT_IMAGE_SIZE);

    const fileName = createFileName(file);

    const { data, error } = await db.storage
      .from("product-images")
      .upload(fileName, file, {
        cacheControl: "3600",
        upsert: false,
        contentType: file.type
      });

    if (error) throw error;

    return data.path;
  }

  function setProductPreview(src, isTemporary = false) {
    const preview = $("image-preview");

    revokePreview("product");

    if (!src) {
      preview.hidden = true;
      preview.removeAttribute("src");
      return;
    }

    if (isTemporary) {
      productPreviewUrl = src;
    }

    preview.src = src;
    preview.hidden = false;
  }

  $("product-image").addEventListener("change", event => {
    const file = event.target.files[0];

    if (!file) {
      setProductPreview(null);
      return;
    }

    try {
      validateImage(file, MAX_PRODUCT_IMAGE_SIZE);

      const previewUrl = URL.createObjectURL(file);

      setProductPreview(previewUrl, true);

    } catch (error) {
      alert(getErrorMessage(error));

      event.target.value = "";
      setProductPreview(null);
    }
  });

  // ==========================================
  // 7. RESET FORM PRODUK
  // ==========================================

  function resetForm() {
    $("product-form").reset();

    $("product-id").value = "";
    $("product-active").checked = true;
    $("product-order").value = "0";

    setProductPreview(null);

    $("save-product").textContent = "Simpan produk";
    $("save-product").disabled = false;

    $("cancel-edit").hidden = true;
  }

  // ==========================================
  // 8. PENGATURAN LOGO TOKO
  // ==========================================

  async function loadStoreSettings() {
    try {
      const { data, error } = await db
        .from("store_settings")
        .select("id, store_name, logo_path")
        .eq("id", 1)
        .maybeSingle();

      if (error) throw error;

      if (!data) {
        currentLogoPath = null;

        $("current-store-logo").hidden = true;
        $("no-store-logo").hidden = false;

        showMessage(
          "store-logo-message",
          "Pengaturan toko dengan ID 1 tidak ditemukan.",
          true
        );

        return false;
      }

      currentLogoPath = data.logo_path || null;

      if (currentLogoPath) {
        const { data: publicData } = db.storage
          .from("store-assets")
          .getPublicUrl(currentLogoPath);

        $("current-store-logo").src = publicData.publicUrl;
        $("current-store-logo").hidden = false;
        $("no-store-logo").hidden = true;

      } else {
        $("current-store-logo").hidden = true;
        $("current-store-logo").removeAttribute("src");
        $("no-store-logo").hidden = false;
      }

      return true;

    } catch (error) {
      console.error("Gagal memuat pengaturan toko:", error);

      showMessage(
        "store-logo-message",
        "Gagal memuat logo: " + getErrorMessage(error),
        true
      );

      return false;
    }
  }

  async function uploadStoreLogo(file) {
    validateImage(file, MAX_LOGO_SIZE);

    const fileName = createFileName(file, "logos");

    const { data, error } = await db.storage
      .from("store-assets")
      .upload(fileName, file, {
        cacheControl: "3600",
        upsert: false,
        contentType: file.type
      });

    if (error) throw error;

    return data.path;
  }

  $("store-logo").addEventListener("change", event => {
    const file = event.target.files[0];

    revokePreview("logo");

    const preview = $("store-logo-preview");

    if (!file) {
      preview.hidden = true;
      preview.removeAttribute("src");
      return;
    }

    try {
      validateImage(file, MAX_LOGO_SIZE);

      logoPreviewUrl = URL.createObjectURL(file);

      preview.src = logoPreviewUrl;
      preview.hidden = false;

      showMessage(
        "store-logo-message",
        "Preview logo siap. Klik Simpan Logo untuk mengunggah."
      );

    } catch (error) {
      alert(getErrorMessage(error));

      event.target.value = "";

      preview.hidden = true;
      preview.removeAttribute("src");

      showMessage(
        "store-logo-message",
        getErrorMessage(error),
        true
      );
    }
  });

  $("store-logo-form").addEventListener("submit", async event => {
    event.preventDefault();

    const input = $("store-logo");
    const file = input.files[0];

    if (!file) {
      showMessage(
        "store-logo-message",
        "Pilih logo terlebih dahulu.",
        true
      );
      return;
    }

    const button = $("save-store-logo");

    button.disabled = true;

    let uploadedPath = null;

    try {
      validateImage(file, MAX_LOGO_SIZE);

      showMessage(
        "store-logo-message",
        "Mengunggah logo..."
      );

      uploadedPath = await uploadStoreLogo(file);

      showMessage(
        "store-logo-message",
        "Menyimpan pengaturan logo..."
      );

      const oldLogoPath = currentLogoPath;

      const { data, error } = await db
        .from("store_settings")
        .update({
          logo_path: uploadedPath
        })
        .eq("id", 1)
        .select("id, logo_path")
        .maybeSingle();

      if (error) throw error;

      if (!data) {
        throw new Error(
          "Logo terunggah, tetapi pengaturan toko tidak berhasil diperbarui. Periksa izin admin dan data toko."
        );
      }

      currentLogoPath = data.logo_path;

      const { data: publicData } = db.storage
        .from("store-assets")
        .getPublicUrl(currentLogoPath);

      $("current-store-logo").src = publicData.publicUrl;
      $("current-store-logo").hidden = false;
      $("no-store-logo").hidden = true;

      input.value = "";

      revokePreview("logo");

      $("store-logo-preview").hidden = true;
      $("store-logo-preview").removeAttribute("src");

      showMessage(
        "store-logo-message",
        "Logo toko berhasil diperbarui."
      );

      // Hapus logo lama setelah logo baru berhasil disimpan.
      if (oldLogoPath && oldLogoPath !== currentLogoPath) {
        await removeStorageFile("store-assets", oldLogoPath);
      }

    } catch (error) {
      console.error("Gagal menyimpan logo:", error);

      // Bersihkan file baru jika penyimpanan database gagal.
      if (uploadedPath) {
        await removeStorageFile("store-assets", uploadedPath);
      }

      showMessage(
        "store-logo-message",
        "Gagal menyimpan logo: " + getErrorMessage(error),
        true
      );

    } finally {
      button.disabled = false;
    }
  });

  // ==========================================
  // 9. LOGIN ADMIN
  // ==========================================

  $("login-form").addEventListener("submit", async event => {
    event.preventDefault();

    const button = $("login-form").querySelector(
      'button[type="submit"]'
    );

    if (button) button.disabled = true;

    showMessage("login-message", "Memeriksa akun...");

    try {
      const { error } = await db.auth.signInWithPassword({
        email: $("login-email").value.trim(),
        password: $("login-password").value
      });

      if (error) throw error;

      await checkLogin();

    } catch (error) {
      showMessage(
        "login-message",
        getErrorMessage(error),
        true
      );

    } finally {
      if (button) button.disabled = false;
    }
  });

  // ==========================================
  // 10. LOGOUT ADMIN
  // ==========================================

  $("logout-button").addEventListener("click", async () => {
    try {
      const { error } = await db.auth.signOut();

      if (error) throw error;

      products = [];

      resetForm();

      $("login-password").value = "";

      $("store-logo-form").reset();

      revokePreview("logo");

      $("store-logo-preview").hidden = true;
      $("store-logo-preview").removeAttribute("src");

      showLogin();

    } catch (error) {
      alert(
        "Gagal keluar: " + getErrorMessage(error)
      );
    }
  });

  // ==========================================
  // 11. SIMPAN PRODUK
  // ==========================================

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
      showMessage(
        "product-message",
        "Periksa nama, harga, stok, dan urutan.",
        true
      );
      return;
    }

    const button = $("save-product");

    button.disabled = true;

    let uploadedPath = null;

    try {
      const imageFile = $("product-image").files[0] || null;

      if (imageFile) {
        showMessage(
          "product-message",
          "Mengunggah foto produk..."
        );

        uploadedPath = await uploadProductImage(imageFile);

        payload.image_path = uploadedPath;
      }

      showMessage(
        "product-message",
        "Menyimpan produk..."
      );

      const result = id
        ? await db
            .from("products")
            .update(payload)
            .eq("id", id)
        : await db
            .from("products")
            .insert(payload);

      if (result.error) throw result.error;

      resetForm();

      const refreshed = await loadProducts();

      showMessage(
        "product-message",
        refreshed
          ? "Produk berhasil disimpan."
          : "Produk tersimpan, tetapi daftar produk gagal diperbarui. Silakan muat ulang."
        ,
        !refreshed
      );

    } catch (error) {
      console.error("Gagal menyimpan produk:", error);

      if (uploadedPath) {
        await removeStorageFile("product-images", uploadedPath);
      }

      showMessage(
        "product-message",
        "Gagal: " + getErrorMessage(error),
        true
      );

    } finally {
      button.disabled = false;
    }
  });

  // ==========================================
  // 12. EDIT DAN HAPUS PRODUK
  // ==========================================

  $("product-rows").addEventListener("click", async event => {
    const target = event.target;

    if (!target.closest) return;

    const edit = target.closest("[data-edit]");
    const remove = target.closest("[data-delete]");

    // EDIT PRODUK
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

      $("product-image").value = "";

      if (p.image_path) {
        const { data } = db.storage
          .from("product-images")
          .getPublicUrl(p.image_path);

        setProductPreview(data.publicUrl);
      } else {
        setProductPreview(null);
      }

      $("save-product").textContent = "Simpan perubahan";
      $("cancel-edit").hidden = false;

      window.scrollTo({
        top: 0,
        behavior: "smooth"
      });

      return;
    }

    // HAPUS PRODUK
    if (remove) {
      const p = products.find(
        item => String(item.id) === remove.dataset.delete
      );

      if (!p) return;

      if (!window.confirm(
        `Yakin ingin menghapus produk "${p.name}"?`
      )) return;

      try {
        const { error } = await db
          .from("products")
          .delete()
          .eq("id", p.id);

        if (error) throw error;

        showMessage(
          "product-message",
          "Produk berhasil dihapus."
        );

        await loadProducts();

      } catch (error) {
        const message = getErrorMessage(error);

        if (
          error.code === "23503" ||
          message.toLowerCase().includes("foreign key")
        ) {
          showMessage(
            "product-message",
            "Produk tidak dapat dihapus karena sudah memiliki riwayat pesanan. Silakan nonaktifkan produk.",
            true
          );
        } else {
          showMessage(
            "product-message",
            "Gagal menghapus produk: " + message,
            true
          );
        }
      }
    }
  });

  // ==========================================
  // 13. TOMBOL LAINNYA
  // ==========================================

  $("cancel-edit").addEventListener("click", resetForm);

  $("refresh-products").addEventListener("click", loadProducts);

  // ==========================================
  // 14. JALANKAN APLIKASI
  // ==========================================

  checkLogin();

})();
