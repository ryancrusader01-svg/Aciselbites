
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
  let addonGroups = [];
  let addonOptions = [];
  let selectedAddonProductId = "";
  let addonLoadRequest = 0;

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

      populateAddonProductSelect();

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

      if (oldLogoPath && oldLogoPath !== currentLogoPath) {
        await removeStorageFile("store-assets", oldLogoPath);
      }

    } catch (error) {
      console.error("Gagal menyimpan logo:", error);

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
      addonGroups = [];
      addonOptions = [];
      selectedAddonProductId = "";
      addonLoadRequest++;

      $("addon-management").hidden = true;
      $("addon-product-select").value = "";

      $("addon-groups-list").innerHTML =
        "<p>Pilih produk untuk melihat add-on.</p>";

      resetAddonGroupForm();
      resetAddonOptionForm();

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
          : "Produk tersimpan, tetapi daftar produk gagal diperbarui. Silakan muat ulang.",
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
  // 13. PENGELOLAAN ADD-ON PRODUK
  // ==========================================

  function populateAddonProductSelect() {
    const select = $("addon-product-select");

    if (!select) return;

    const previousValue = selectedAddonProductId;

    select.innerHTML =
      '<option value="">Pilih produk terlebih dahulu</option>' +
      products.map(p => `
        <option value="${escapeHTML(p.id)}">
          ${escapeHTML(p.name)}
        </option>
      `).join("");

    if (products.some(p => String(p.id) === previousValue)) {
      select.value = previousValue;
    } else {
      selectedAddonProductId = "";
      addonLoadRequest++;
      select.value = "";
      $("addon-management").hidden = true;
    }
  }

  function resetAddonGroupForm() {
    $("addon-group-form").reset();

    $("addon-group-id").value = "";
    $("addon-group-type").value = "single";
    $("addon-group-min").value = "1";
    $("addon-group-max").value = "1";
    $("addon-group-order").value = "0";
    $("addon-group-required").checked = true;
    $("addon-group-active").checked = true;

    $("save-addon-group").textContent = "Simpan Grup";
    $("save-addon-group").disabled = false;
    $("cancel-addon-group").hidden = true;
  }

  function resetAddonOptionForm() {
    $("addon-option-form").reset();

    $("addon-option-id").value = "";
    $("addon-option-price").value = "0";
    $("addon-option-order").value = "0";
    $("addon-option-active").checked = true;

    $("save-addon-option").textContent = "Simpan Pilihan";
    $("save-addon-option").disabled = false;
    $("cancel-addon-option").hidden = true;
  }

  async function loadAddonSettings(productId) {
    if (!productId) return;

    const requestId = ++addonLoadRequest;
    const list = $("addon-groups-list");

    list.innerHTML = "<p>Memuat pengaturan add-on...</p>";

    try {
      const { data: groups, error: groupError } = await db
        .from("product_addon_groups")
        .select("*")
        .eq("product_id", productId)
        .order("sort_order", { ascending: true });

      if (groupError) throw groupError;

      const { data: options, error: optionError } = await db
        .from("product_addons")
        .select("*")
        .eq("product_id", productId)
        .order("sort_order", { ascending: true });

      if (optionError) throw optionError;

      if (
        requestId !== addonLoadRequest ||
        String(productId) !== String(selectedAddonProductId)
      ) {
        return;
      }

      addonGroups = groups || [];
      addonOptions = options || [];

      const groupSelect = $("addon-option-group");

      groupSelect.innerHTML =
        '<option value="">Pilih grup</option>' +
        addonGroups.map(group => `
          <option value="${escapeHTML(group.id)}">
            ${escapeHTML(group.name)}
          </option>
        `).join("");

      renderAddonGroups();

    } catch (error) {
      if (requestId !== addonLoadRequest) return;

      console.error("Gagal memuat add-on:", error);

      list.innerHTML = "<p>Gagal memuat pengaturan add-on.</p>";

      showMessage(
        "addon-group-message",
        getErrorMessage(error),
        true
      );
    }
  }

  function renderAddonGroups() {
    const list = $("addon-groups-list");

    if (!addonGroups.length) {
      list.innerHTML = "<p>Belum ada grup pilihan untuk produk ini.</p>";
      return;
    }

    list.innerHTML = addonGroups.map(group => {
      const options = addonOptions.filter(
        option =>
          String(option.addon_group_id) === String(group.id)
      );

      return `
        <div class="addon-group-card">

          <h3>${escapeHTML(group.name)}</h3>

          <p>
            Jenis: ${group.selection_type === "single"
              ? "Pilih satu"
              : "Pilih beberapa"}
          </p>

          <p>
            Minimal: ${group.min_select}
            |
            Maksimal: ${group.max_select ?? "Tidak dibatasi"}
          </p>

          <p>
            Status: ${group.is_active ? "Aktif" : "Nonaktif"}
            |
            ${group.is_required ? "Wajib" : "Opsional"}
          </p>

          <div class="addon-option-actions">
            <button
              type="button"
              data-edit-addon-group="${escapeHTML(group.id)}"
            >Edit Grup</button>

            <button
              type="button"
              data-toggle-addon-group="${escapeHTML(group.id)}"
            >${group.is_active ? "Nonaktifkan" : "Aktifkan"}</button>
          </div>

          <hr>

          <strong>Daftar pilihan:</strong>

          ${options.length
            ? options.map(option => `
              <div class="addon-option-row">

                <div>
                  <strong>${escapeHTML(option.name)}</strong>
                  <br>
                  ${money(option.price)}
                  <br>
                  <small>
                    ${option.is_active ? "Aktif" : "Nonaktif"}
                  </small>
                </div>

                <div class="addon-option-actions">

                  <button
                    type="button"
                    data-edit-addon-option="${escapeHTML(option.id)}"
                  >Edit</button>

                  <button
                    type="button"
                    data-toggle-addon-option="${escapeHTML(option.id)}"
                  >${option.is_active ? "Nonaktifkan" : "Aktifkan"}</button>

                </div>

              </div>
            `).join("")
            : "<p>Belum ada pilihan.</p>"
          }

        </div>
      `;
    }).join("");
  }

  // PILIH PRODUK UNTUK MENGATUR ADD-ON

  $("addon-product-select").addEventListener("change", async event => {
    selectedAddonProductId = event.target.value;
    addonLoadRequest++;

    const management = $("addon-management");

    resetAddonGroupForm();
    resetAddonOptionForm();

    addonGroups = [];
    addonOptions = [];

    if (!selectedAddonProductId) {
      management.hidden = true;

      $("addon-groups-list").innerHTML =
        "<p>Pilih produk untuk melihat add-on.</p>";

      return;
    }

    management.hidden = false;

    await loadAddonSettings(selectedAddonProductId);
  });

  // SIMPAN GRUP ADD-ON

  $("addon-group-form").addEventListener("submit", async event => {
    event.preventDefault();

    if (!selectedAddonProductId) return;

    const id = $("addon-group-id").value;
    const selectionType = $("addon-group-type").value;
    const required = $("addon-group-required").checked;

    const minSelect = Number($("addon-group-min").value);
    const maxValue = $("addon-group-max").value;
    const maxSelect = maxValue === "" ? null : Number(maxValue);
    const sortOrder = Number($("addon-group-order").value);

    const payload = {
      product_id: selectedAddonProductId,
      name: $("addon-group-name").value.trim(),
      selection_type: selectionType,
      is_required: required,
      min_select: minSelect,
      max_select: maxSelect,
      is_active: $("addon-group-active").checked,
      sort_order: sortOrder
    };

    const invalid =
      !payload.name ||
      !["single", "multiple"].includes(selectionType) ||
      !Number.isSafeInteger(minSelect) ||
      minSelect < 0 ||
      (required && minSelect < 1) ||
      (maxSelect !== null &&
        (!Number.isSafeInteger(maxSelect) ||
         maxSelect < 1 ||
         minSelect > maxSelect)) ||
      (selectionType === "single" &&
        (maxSelect !== 1 || minSelect > 1)) ||
      !Number.isSafeInteger(sortOrder) ||
      sortOrder < 0;

    if (invalid) {
      showMessage(
        "addon-group-message",
        "Periksa nama, jenis, minimal, maksimal, dan urutan pilihan.",
        true
      );
      return;
    }

    if (id) {
      const existingGroup = addonGroups.find(
        item =>
          String(item.id) === String(id) &&
          String(item.product_id) === String(selectedAddonProductId)
      );

      if (!existingGroup) {
        showMessage(
          "addon-group-message",
          "Grup tidak ditemukan pada produk ini.",
          true
        );
        return;
      }
    }

    const button = $("save-addon-group");
    button.disabled = true;

    try {
      showMessage("addon-group-message", "Menyimpan grup...");

      const result = id
        ? await db
            .from("product_addon_groups")
            .update(payload)
            .eq("id", id)
            .eq("product_id", selectedAddonProductId)
        : await db
            .from("product_addon_groups")
            .insert(payload);

      if (result.error) throw result.error;

      resetAddonGroupForm();

      await loadAddonSettings(selectedAddonProductId);

      showMessage(
        "addon-group-message",
        "Grup pilihan berhasil disimpan."
      );

    } catch (error) {
      console.error("Gagal menyimpan grup:", error);

      showMessage(
        "addon-group-message",
        getErrorMessage(error),
        true
      );

    } finally {
      button.disabled = false;
    }
  });

  // SIMPAN PILIHAN ADD-ON

  $("addon-option-form").addEventListener("submit", async event => {
    event.preventDefault();

    if (!selectedAddonProductId) return;

    const id = $("addon-option-id").value;
    const groupId = $("addon-option-group").value;

    const group = addonGroups.find(
      item =>
        String(item.id) === groupId &&
        String(item.product_id) === String(selectedAddonProductId)
    );

    if (!group) {
      showMessage(
        "addon-option-message",
        "Grup tidak valid atau bukan milik produk ini.",
        true
      );
      return;
    }

    if (id) {
      const existingOption = addonOptions.find(
        item =>
          String(item.id) === id &&
          String(item.product_id) === String(selectedAddonProductId)
      );

      if (!existingOption) {
        showMessage(
          "addon-option-message",
          "Pilihan add-on tidak ditemukan pada produk ini.",
          true
        );
        return;
      }
    }

    const payload = {
      product_id: selectedAddonProductId,
      addon_group_id: groupId,
      name: $("addon-option-name").value.trim(),
      price: Number($("addon-option-price").value),
      sort_order: Number($("addon-option-order").value),
      is_active: $("addon-option-active").checked
    };

    if (
      !payload.name ||
      !Number.isSafeInteger(payload.price) ||
      payload.price < 0 ||
      !Number.isSafeInteger(payload.sort_order) ||
      payload.sort_order < 0
    ) {
      showMessage(
        "addon-option-message",
        "Periksa nama, harga, dan urutan pilihan.",
        true
      );
      return;
    }

    const button = $("save-addon-option");
    button.disabled = true;

    try {
      showMessage("addon-option-message", "Menyimpan pilihan...");

      const result = id
        ? await db
            .from("product_addons")
            .update(payload)
            .eq("id", id)
            .eq("product_id", selectedAddonProductId)
        : await db
            .from("product_addons")
            .insert(payload);

      if (result.error) throw result.error;

      resetAddonOptionForm();

      await loadAddonSettings(selectedAddonProductId);

      showMessage(
        "addon-option-message",
        "Pilihan add-on berhasil disimpan."
      );

    } catch (error) {
      console.error("Gagal menyimpan pilihan:", error);

      showMessage(
        "addon-option-message",
        getErrorMessage(error),
        true
      );

    } finally {
      button.disabled = false;
    }
  });

  // EDIT DAN AKTIF/NONAKTIF GRUP SERTA PILIHAN

  $("addon-groups-list").addEventListener("click", async event => {
    const target = event.target;

    if (!target.closest || !selectedAddonProductId) return;

    const editGroup = target.closest("[data-edit-addon-group]");
    const toggleGroup = target.closest("[data-toggle-addon-group]");
    const editOption = target.closest("[data-edit-addon-option]");
    const toggleOption = target.closest("[data-toggle-addon-option]");

    try {
      if (editGroup) {
        const group = addonGroups.find(
          item =>
            String(item.id) === editGroup.dataset.editAddonGroup &&
            String(item.product_id) === String(selectedAddonProductId)
        );

        if (!group) return;

        $("addon-group-id").value = group.id;
        $("addon-group-name").value = group.name;
        $("addon-group-type").value = group.selection_type;
        $("addon-group-min").value = group.min_select;
        $("addon-group-max").value = group.max_select ?? "";
        $("addon-group-order").value = group.sort_order;
        $("addon-group-required").checked = group.is_required;
        $("addon-group-active").checked = group.is_active;

        $("save-addon-group").textContent = "Simpan Perubahan";
        $("cancel-addon-group").hidden = false;

        $("addon-group-form").scrollIntoView({
          behavior: "smooth",
          block: "center"
        });

        return;
      }

      if (toggleGroup) {
        const group = addonGroups.find(
          item =>
            String(item.id) === toggleGroup.dataset.toggleAddonGroup &&
            String(item.product_id) === String(selectedAddonProductId)
        );

        if (!group) return;

        const { error } = await db
          .from("product_addon_groups")
          .update({ is_active: !group.is_active })
          .eq("id", group.id)
          .eq("product_id", selectedAddonProductId);

        if (error) throw error;

        await loadAddonSettings(selectedAddonProductId);
        return;
      }

      if (editOption) {
        const option = addonOptions.find(
          item =>
            String(item.id) === editOption.dataset.editAddonOption &&
            String(item.product_id) === String(selectedAddonProductId)
        );

        if (!option) return;

        $("addon-option-id").value = option.id;
        $("addon-option-group").value = option.addon_group_id || "";
        $("addon-option-name").value = option.name;
        $("addon-option-price").value = option.price;
        $("addon-option-order").value = option.sort_order;
        $("addon-option-active").checked = option.is_active;

        $("save-addon-option").textContent = "Simpan Perubahan";
        $("cancel-addon-option").hidden = false;

        $("addon-option-form").scrollIntoView({
          behavior: "smooth",
          block: "center"
        });

        return;
      }

      if (toggleOption) {
        const option = addonOptions.find(
          item =>
            String(item.id) === toggleOption.dataset.toggleAddonOption &&
            String(item.product_id) === String(selectedAddonProductId)
        );

        if (!option) return;

        const { error } = await db
          .from("product_addons")
          .update({ is_active: !option.is_active })
          .eq("id", option.id)
          .eq("product_id", selectedAddonProductId);

        if (error) throw error;

        await loadAddonSettings(selectedAddonProductId);
      }

    } catch (error) {
      console.error("Gagal mengubah add-on:", error);

      showMessage(
        "addon-group-message",
        getErrorMessage(error),
        true
      );
    }
  });

  // BATAL EDIT ADD-ON

  $("cancel-addon-group").addEventListener(
    "click",
    resetAddonGroupForm
  );

  $("cancel-addon-option").addEventListener(
    "click",
    resetAddonOptionForm
  );

  // ==========================================
  // 14. TOMBOL LAINNYA
  // ==========================================

  $("cancel-edit").addEventListener("click", resetForm);

  $("refresh-products").addEventListener("click", loadProducts);

  // ==========================================
  // 15. JALANKAN APLIKASI
  // ==========================================

  checkLogin();

})();
