
(() => {
  const config = window.ACISELBITES_CONFIG || {};
  const wa = String(config.whatsappNumber || "").replace(/\D/g, "");

  const supabase = window.supabase.createClient(
    config.supabaseUrl,
    config.supabaseAnonKey
  );

  const $ = id => document.getElementById(id);

  let products = [];
  let paymentMethods = [];
  const cart = new Map();

  let category = "Semua";
  let submitting = false;
  let toastTimer;

  const money = n =>
    new Intl.NumberFormat("id-ID", {
      style: "currency",
      currency: "IDR",
      maximumFractionDigits: 0
    }).format(Number(n) || 0);

  const escapeHTML = value =>
    String(value ?? "").replace(/[&<>"']/g, c => ({
      "&": "&amp;",
      "<": "&lt;",
      ">": "&gt;",
      '"': "&quot;",
      "'": "&#039;"
    })[c]);

  // Tahun pada footer
  $("year").textContent = new Date().getFullYear();

  // URL gambar produk dari Supabase Storage
  function getImageUrl(path) {
    if (!path) return "";

    return supabase.storage
      .from("product-images")
      .getPublicUrl(path).data.publicUrl;
  }

  // Notifikasi
  function toast(message) {
    const el = $("toast");

    el.textContent = message;
    el.classList.add("show");

    clearTimeout(toastTimer);

    toastTimer = setTimeout(() => {
      el.classList.remove("show");
    }, 3500);
  }

  // =====================================
  // METODE PEMBAYARAN
  // =====================================

  async function loadPaymentMethods() {
    const container = $("payment-options");

    container.innerHTML =
      '<p class="notice">Memuat metode pembayaran...</p>';

    const { data, error } = await supabase
      .from("payment_methods")
      .select(`
        id,
        code,
        display_name,
        payment_type,
        instructions,
        account_name,
        account_number,
        bank_name,
        image_path,
        sort_order
      `)
      .eq("is_enabled", true)
      .order("sort_order", { ascending: true });

    if (error) {
      console.error("Payment methods:", error);

      container.innerHTML =
        '<p class="notice">Metode pembayaran gagal dimuat. Silakan muat ulang halaman.</p>';

      return;
    }

    paymentMethods = data || [];

    if (!paymentMethods.length) {
      container.innerHTML =
        '<p class="notice">Belum ada metode pembayaran tersedia.</p>';

      return;
    }

    container.innerHTML = paymentMethods.map(method => `
      <button
        type="button"
        class="payment-card"
        data-payment="${escapeHTML(method.id)}"
        aria-pressed="false"
      >
        <strong>${escapeHTML(method.display_name)}</strong>
        <small>${escapeHTML(method.bank_name || method.payment_type)}</small>
      </button>
    `).join("");

    selectPaymentMethod(paymentMethods[0].id);
  }

  function selectPaymentMethod(id) {
    const method = paymentMethods.find(
      item => String(item.id) === String(id)
    );

    if (!method) return;

    $("payment-method").value = method.id;

    document.querySelectorAll(".payment-card").forEach(card => {
      const selected = card.dataset.payment === String(id);

      card.classList.toggle("active", selected);
      card.setAttribute("aria-pressed", String(selected));
    });

    let detail = `
      <h3>${escapeHTML(method.display_name)}</h3>
      <p>${escapeHTML(method.instructions || "")}</p>
    `;

    if (method.payment_type === "bank_transfer") {
      detail += `
        <div class="payment-account">
          <p>Bank: <b>${escapeHTML(method.bank_name || "")}</b></p>
          <p>Nama rekening: <b>${escapeHTML(method.account_name || "")}</b></p>
          <p>Nomor rekening: <b>${escapeHTML(method.account_number || "")}</b></p>
        </div>
      `;
    }

    if (method.payment_type === "qris_manual") {
      if (method.image_path) {
        detail += `
          <img
            class="qris-image"
            src="${escapeHTML(method.image_path)}"
            alt="QRIS ${escapeHTML(method.display_name)}"
          >
        `;
      }
    }

    $("payment-detail").innerHTML = detail;
    $("payment-detail").hidden = false;
  }

  $("payment-options").addEventListener("click", event => {
    const button = event.target.closest("[data-payment]");

    if (!button) return;

    selectPaymentMethod(button.dataset.payment);
  });

  // =====================================
  // KATALOG PRODUK
  // =====================================

  async function loadProducts() {
    $("products").innerHTML =
      '<div class="empty">Memuat menu ACISELBITES...</div>';

    const { data, error } = await supabase
      .from("products")
      .select("id,name,category,description,price,stock,emoji,image_path,is_active,sort_order")
      .eq("is_active", true)
      .order("sort_order", { ascending: true });

    if (error) {
      console.error("Supabase:", error);

      $("products").innerHTML =
        '<div class="empty">Katalog belum dapat dimuat. Silakan coba lagi.</div>';

      toast("Gagal menghubungkan katalog.");

      return;
    }

    products = data || [];

    render();
    renderCart();
  }

  function render() {
    const q = $("search").value.trim().toLowerCase();

    const list = products.filter(p =>
      (category === "Semua" || p.category === category) &&
      (
        String(p.name || "").toLowerCase().includes(q) ||
        String(p.description || "").toLowerCase().includes(q)
      )
    );

    $("menu-count").textContent = `${list.length} menu`;

    $("products").innerHTML = list.length
      ? list.map(p => {
          const image = getImageUrl(p.image_path);

          const photo = image
            ? `<img src="${escapeHTML(image)}" alt="${escapeHTML(p.name)}" loading="lazy">`
            : escapeHTML(p.emoji || "🍽️");

          const stock = Number(p.stock) || 0;
          const id = escapeHTML(p.id);

          return `
            <article class="product">
              <div class="product-photo">${photo}</div>

              <div class="product-info">
                <span class="category">${escapeHTML(p.category || "Menu")}</span>

                <h3>${escapeHTML(p.name)}</h3>

                <p class="description">
                  ${escapeHTML(p.description || "")}
                </p>

                <div class="stock ${stock <= 0 ? "out" : ""}">
                  ${stock > 0 ? `Stok tersedia: ${stock}` : "Stok habis"}
                </div>

                <div class="product-bottom">
                  <b class="price">${money(p.price)}</b>

                  <button
                    class="add"
                    data-add="${id}"
                    ${stock <= 0 ? "disabled" : ""}
                  >
                    ${stock > 0 ? "+ Tambah" : "Habis"}
                  </button>
                </div>
              </div>
            </article>
          `;
        }).join("")
      : '<div class="empty">Belum ada produk tersedia.</div>';
  }

  // =====================================
  // KERANJANG
  // =====================================

  function totals() {
    let count = 0;
    let total = 0;

    for (const [id, qty] of cart) {
      const p = products.find(
        x => String(x.id) === String(id)
      );

      if (p) {
        count += qty;
        total += Number(p.price) * qty;
      }
    }

    $("cart-count").textContent = count;
    $("cart-total").textContent = money(total);

    return { count, total };
  }

  function renderCart() {
    const lines = [...cart.entries()]
      .map(([id, qty]) => ({
        p: products.find(
          p => String(p.id) === String(id)
        ),
        qty
      }))
      .filter(x => x.p);

    $("cart-items").innerHTML = lines.length
      ? lines.map(({ p, qty }) => `
          <div class="cart-line">
            <div>
              <b>${escapeHTML(p.name)}</b>
              <small>${money(p.price)} / item</small>
            </div>

            <div class="qty">
              <button
                data-qty="${escapeHTML(p.id)}"
                data-delta="-1"
              >−</button>

              <b>${qty}</b>

              <button
                data-qty="${escapeHTML(p.id)}"
                data-delta="1"
              >+</button>
            </div>
          </div>
        `).join("")
      : '<p class="muted">Keranjang masih kosong.</p>';

    totals();
  }

  $("products").addEventListener("click", event => {
    const button = event.target.closest("[data-add]");

    if (!button) return;

    const id = button.dataset.add;

    const p = products.find(
      x => String(x.id) === id
    );

    if (!p || Number(p.stock) <= 0) return;

    const next = (cart.get(id) || 0) + 1;

    if (next > Number(p.stock)) {
      toast("Jumlah melebihi stok tersedia.");
      return;
    }

    cart.set(id, next);

    renderCart();

    toast("Menu ditambahkan.");
  });

  $("filters").addEventListener("click", event => {
    const button = event.target.closest("[data-category]");

    if (!button) return;

    category = button.dataset.category;

    document.querySelectorAll(".filter").forEach(b =>
      b.classList.toggle("active", b === button)
    );

    render();
  });

  $("search").addEventListener("input", render);

  $("open-cart").addEventListener("click", () => {
    $("cart-dialog").showModal();
    renderCart();
  });

  $("close-cart").addEventListener("click", () => {
    $("cart-dialog").close();
  });

  $("cart-items").addEventListener("click", event => {
    const button = event.target.closest("[data-qty]");

    if (!button) return;

    const id = button.dataset.qty;

    const p = products.find(
      x => String(x.id) === String(id)
    );

    const next =
      (cart.get(id) || 0) + Number(button.dataset.delta);

    if (next <= 0) {
      cart.delete(id);
    } else if (p && next <= Number(p.stock)) {
      cart.set(id, next);
    } else {
      toast("Stok tidak mencukupi.");
    }

    renderCart();
  });

  // =====================================
  // PICK UP DAN DELIVERY
  // =====================================

  function updateDeliveryFields() {
    const isDelivery =
      $("fulfillment").value === "Delivery";

    $("delivery-fields").hidden = !isDelivery;
    $("address").required = isDelivery;

    document.querySelectorAll(".fulfillment-card").forEach(card => {
      const selected =
        card.dataset.value === $("fulfillment").value;

      card.classList.toggle("active", selected);

      card.setAttribute(
        "aria-pressed",
        String(selected)
      );
    });

    if (!isDelivery) {
      $("address").value = "";
      $("maps-url").value = "";
    }
  }

  document.querySelectorAll(".fulfillment-card").forEach(card => {
    card.addEventListener("click", () => {
      $("fulfillment").value = card.dataset.value;
      updateDeliveryFields();
    });
  });

  $("fulfillment").addEventListener(
    "change",
    updateDeliveryFields
  );

  updateDeliveryFields();

  // =====================================
  // CHECKOUT
  // =====================================

  $("checkout").addEventListener("submit", async event => {
    event.preventDefault();

    if (submitting) return;

    if (!cart.size) {
      toast("Keranjang masih kosong.");
      return;
    }

    if (!wa) {
      toast("Nomor WhatsApp belum dikonfigurasi.");
      return;
    }

    const form = event.currentTarget;
    const data = new FormData(form);

    const name = String(data.get("name") || "").trim();
    const phone = String(data.get("phone") || "").trim();
    const fulfillment = String(data.get("fulfillment") || "");
    const address = String(data.get("address") || "").trim();
    const mapsUrl = String(data.get("maps_url") || "").trim();
    const note = String(data.get("note") || "").trim();

    const paymentMethodId = $("payment-method").value;
    const proofFile = $("payment-proof").files[0];

    // Validasi metode pembayaran
    if (!paymentMethodId) {
      toast("Silakan pilih metode pembayaran.");
      return;
    }

    if (!paymentMethods.some(
      method => String(method.id) === String(paymentMethodId)
    )) {
      toast("Metode pembayaran tidak valid. Muat ulang halaman.");
      return;
    }

    // Validasi bukti pembayaran
    if (!proofFile) {
      toast("Silakan unggah bukti pembayaran.");
      $("payment-proof").focus();
      return;
    }

    const allowedTypes = [
      "image/jpeg",
      "image/png",
      "image/webp",
      "application/pdf"
    ];

    if (!allowedTypes.includes(proofFile.type)) {
      toast("Format bukti pembayaran harus JPG, PNG, WEBP, atau PDF.");
      return;
    }

    if (proofFile.size > 5 * 1024 * 1024) {
      toast("Ukuran bukti pembayaran maksimal 5 MB.");
      return;
    }

    // Validasi data pelanggan
    if (!name || !phone) {
      toast("Nama dan nomor WhatsApp wajib diisi.");
      return;
    }

    if (fulfillment === "Delivery" && !address) {
      toast("Alamat pengantaran wajib diisi.");
      $("address").focus();
      return;
    }

    // Validasi link Google Maps
    if (fulfillment === "Delivery" && mapsUrl) {
      try {
        const parsed = new URL(mapsUrl);

        if (!["http:", "https:"].includes(parsed.protocol)) {
          throw new Error("URL tidak valid");
        }
      } catch {
        toast("Link Google Maps tidak valid.");
        $("maps-url").focus();
        return;
      }
    }

    // Siapkan item pesanan
    const items = [...cart.entries()].map(
      ([id, quantity]) => ({
        product_id: id,
        quantity
      })
    );

    // Rincian untuk WhatsApp
    const lines = [...cart.entries()].map(([id, qty]) => {
      const p = products.find(
        x => String(x.id) === String(id)
      );

      return p
        ? `${p.name} x ${qty} — ${money(Number(p.price) * qty)}`
        : "";
    }).filter(Boolean);

    submitting = true;

    const submitButton =
      form.querySelector('button[type="submit"]');

    submitButton.disabled = true;
    submitButton.textContent = "Menyimpan pesanan...";

    // Siapkan tab WhatsApp
    const waWindow = window.open("about:blank", "_blank");

    try {
      // Simpan pesanan ke Supabase
      const { data: order, error } = await supabase.rpc(
        "create_customer_order",
        {
          p_customer_name: name,
          p_customer_phone: phone,
          p_order_type: fulfillment,
          p_address: fulfillment === "Delivery" ? address : null,
          p_maps_url: fulfillment === "Delivery" && mapsUrl
            ? mapsUrl
            : null,
          p_notes: note || null,
          p_items: items,
          p_payment_method_id: paymentMethodId
        }
      );

      if (error) {
        console.error("Checkout error:", error);

        throw new Error(
          error.message || "Pesanan gagal disimpan."
        );
      }

      if (
        !order ||
        !order.success ||
        !order.order_number ||
        !order.order_id
      ) {
        throw new Error(
          "Respons pesanan dari server tidak valid."
        );
      }

      // =================================
      // UPLOAD BUKTI PEMBAYARAN
      // =================================

      const extension = proofFile.name
        .split(".")
        .pop()
        .toLowerCase();

      const proofPath =
        `${order.order_id}/${crypto.randomUUID()}.${extension}`;

      const { error: uploadError } = await supabase
        .storage
        .from("payment-proofs")
        .upload(proofPath, proofFile, {
          cacheControl: "3600",
          upsert: false,
          contentType: proofFile.type
        });

      if (uploadError) {
        console.error(
          "Upload bukti pembayaran:",
          uploadError
        );

        throw new Error(
          "Pesanan tersimpan, tetapi bukti pembayaran gagal diunggah. Hubungi admin sebelum mencoba memesan kembali."
        );
      }

      // =================================
      // KIRIM BUKTI UNTUK VERIFIKASI ADMIN
      // =================================

      const {
        data: paymentResult,
        error: paymentError
      } = await supabase.rpc(
        "submit_payment_proof",
        {
          p_order_id: order.order_id,
          p_customer_phone: phone,
          p_proof_path: proofPath
        }
      );

      if (
        paymentError ||
        !paymentResult ||
        !paymentResult.success
      ) {
        console.error(
          "Submit bukti pembayaran:",
          paymentError
        );

        throw new Error(
          "Pesanan tersimpan, tetapi pengiriman bukti pembayaran gagal. Hubungi admin sebelum mencoba memesan kembali."
        );
      }

      // =================================
      // PESAN WHATSAPP
      // =================================

      const selectedPayment = paymentMethods.find(
        m => String(m.id) === String(paymentMethodId)
      );

      const message = [
        `Halo ${config.storeName || "Minci"}, saya sudah membuat pesanan.`,
        "",
        `Nomor pesanan: ${order.order_number}`,
        `Nama: ${name}`,
        `WhatsApp: ${phone}`,
        `Pesanan: ${fulfillment}`,
        `Pembayaran: ${selectedPayment?.display_name || "-"}`,
        "Status pembayaran: Menunggu verifikasi admin",
        "Bukti pembayaran: Sudah diunggah",
        note ? `Catatan: ${note}` : "",
        "",
        "RINCIAN PESANAN",
        ...lines,
        `Subtotal: ${money(order.subtotal)}`,
        `Ongkos kirim: ${
          fulfillment === "Pick up"
            ? money(0)
            : "Menunggu konfirmasi admin"
        }`,
        `Total sementara: ${money(order.total)}`,
        "",
        "Mohon konfirmasi pesanan saya. Terima kasih."
      ].filter(Boolean).join("\n");

      const waUrl =
        `https://wa.me/${wa}?text=${encodeURIComponent(message)}`;

      // Pesan lokasi pengantaran
      const locationMessage = [
        "LOKASI PENGANTARAN ACISELBITES",
        "",
        `Alamat: ${address}`,
        mapsUrl ? `Link Google Maps: ${mapsUrl}` : "",
        "",
        "Mohon gunakan informasi ini untuk pengantaran pesanan."
      ].filter(Boolean).join("\n");

      const waLocationUrl =
        `https://wa.me/${wa}?text=${encodeURIComponent(locationMessage)}`;

      // =================================
      // SELESAIKAN CHECKOUT
      // =================================

      cart.clear();

      renderCart();

      form.reset();

      updateDeliveryFields();

      // Pilih kembali metode pembayaran pertama
      if (paymentMethods.length) {
        selectPaymentMethod(paymentMethods[0].id);
      }

      $("cart-dialog").close();

      toast(
        `Pesanan ${order.order_number} berhasil dibuat. Bukti pembayaran menunggu verifikasi admin.`
      );

      // Buka WhatsApp
      if (waWindow) {
        waWindow.location.href = waUrl;
      } else {
        window.location.href = waUrl;
      }

      // Tombol kirim lokasi untuk Delivery
      if (fulfillment === "Delivery") {
        const locationButton =
          document.createElement("a");

        locationButton.href = waLocationUrl;
        locationButton.target = "_blank";
        locationButton.rel = "noopener";
        locationButton.textContent = "Kirim Lokasi ke Minci";

        locationButton.style.cssText =
          "position:fixed;bottom:75px;left:50%;transform:translateX(-50%);z-index:9999;background:#263d30;color:white;padding:14px 22px;border-radius:12px;text-decoration:none;font-weight:800;box-shadow:0 5px 20px #0003;white-space:nowrap;";

        document.body.appendChild(locationButton);

        locationButton.addEventListener("click", () => {
          locationButton.remove();
        });
      }

    } catch (error) {
      console.error("Checkout:", error);

      if (waWindow) {
        waWindow.close();
      }

      toast(
        error.message && error.message.length < 180
          ? error.message
          : "Pesanan gagal disimpan. Silakan coba lagi."
      );

    } finally {
      submitting = false;

      submitButton.disabled = false;
      submitButton.textContent = "Buat pesanan";
    }
  });

  // =====================================
  // JALANKAN APLIKASI
  // =====================================

  renderCart();
  loadProducts();
  loadPaymentMethods();

})();
