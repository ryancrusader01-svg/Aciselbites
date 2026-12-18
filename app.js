
(() => {
  "use strict";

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
  let pendingCheckout = null;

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

  function createUniqueId() {
    if (window.crypto?.randomUUID) {
      return window.crypto.randomUUID();
    }

    return (
      Date.now().toString(36) +
      Math.random().toString(36).substring(2)
    );
  }

  $("year").textContent = new Date().getFullYear();

  // =====================================================
  // LOGO TOKO ACISELBITES
  // =====================================================

  async function loadStoreLogo() {
    const logo = $("store-logo");
    const fallback = $("brand-fallback");

    if (!logo || !fallback) {
      console.warn("Elemen logo toko tidak ditemukan di index.html.");
      return;
    }

    function showFallback() {
      logo.hidden = true;
      logo.removeAttribute("src");
      fallback.hidden = false;
    }

    showFallback();

    try {
      const { data, error } = await supabase
        .from("store_settings")
        .select("logo_path, updated_at")
        .eq("id", 1)
        .maybeSingle();

      if (error) throw error;

      if (!data || !data.logo_path) {
        showFallback();
        return;
      }

      const { data: publicData } = supabase.storage
        .from("store-assets")
        .getPublicUrl(data.logo_path);

      if (!publicData?.publicUrl) {
        showFallback();
        return;
      }

      // Versi URL membantu browser mengambil logo terbaru
      // setelah admin mengganti logo toko.
      const separator = publicData.publicUrl.includes("?")
        ? "&"
        : "?";

      const version = data.updated_at
        ? new Date(data.updated_at).getTime()
        : Date.now();

      const logoUrl =
        `${publicData.publicUrl}${separator}v=${version}`;

      logo.onload = () => {
        logo.hidden = false;
        fallback.hidden = true;
      };

      logo.onerror = () => {
        console.error("Gambar logo gagal ditampilkan.");
        showFallback();
      };

      logo.src = logoUrl;

    } catch (error) {
      console.error("Gagal memuat logo toko:", error);
      showFallback();
    }
  }

  // =====================================================
  // GAMBAR PRODUK
  // =====================================================

  function getImageUrl(path) {
    if (!path) return "";

    return supabase.storage
      .from("product-images")
      .getPublicUrl(path).data.publicUrl;
  }

  // =====================================================
  // NOTIFIKASI
  // =====================================================

  function toast(message) {
    const el = $("toast");

    el.textContent = message;
    el.classList.add("show");

    clearTimeout(toastTimer);

    toastTimer = setTimeout(() => {
      el.classList.remove("show");
    }, 4500);
  }

  // =====================================================
  // METODE PEMBAYARAN
  // =====================================================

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
        <small>
          ${escapeHTML(method.bank_name || method.payment_type)}
        </small>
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
      const selected =
        card.dataset.payment === String(id);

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
          <p>
            Bank:
            <b>${escapeHTML(method.bank_name || "")}</b>
          </p>

          <p>
            Nama rekening:
            <b>${escapeHTML(method.account_name || "")}</b>
          </p>

          <p>
            Nomor rekening:
            <b>${escapeHTML(method.account_number || "")}</b>
          </p>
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
            loading="lazy"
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

  // =====================================================
  // PRODUK
  // =====================================================

  async function loadProducts() {
    $("products").innerHTML =
      '<div class="empty">Memuat menu ACISELBITES...</div>';

    const { data, error } = await supabase
      .from("products")
      .select(`
        id,
        name,
        category,
        description,
        price,
        stock,
        emoji,
        image_path,
        is_active,
        sort_order
      `)
      .eq("is_active", true)
      .order("sort_order", { ascending: true });

    if (error) {
      console.error("Supabase products:", error);

      $("products").innerHTML = `
        <div class="empty">
          <strong>Katalog belum dapat dimuat.</strong><br>
          Silakan periksa koneksi internet dan coba muat ulang halaman.
        </div>
      `;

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
            ? `
              <img
                src="${escapeHTML(image)}"
                alt="${escapeHTML(p.name)}"
                loading="lazy"
              >
            `
            : escapeHTML(p.emoji || "🍽️");

          const stock = Number(p.stock) || 0;
          const id = escapeHTML(p.id);

          return `
            <article class="product">
              <div class="product-photo">
                ${photo}
              </div>

              <div class="product-info">
                <span class="category">
                  ${escapeHTML(p.category || "Menu")}
                </span>

                <h3>${escapeHTML(p.name)}</h3>

                <p class="description">
                  ${escapeHTML(p.description || "")}
                </p>

                <div class="stock ${stock <= 0 ? "out" : ""}">
                  ${
                    stock > 0
                      ? `Stok tersedia: ${stock}`
                      : "Stok habis"
                  }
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

  // =====================================================
  // KERANJANG DAN FLOATING CART
  // =====================================================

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

    const floatingTotal = $("floating-cart-total");

    if (floatingTotal) {
      floatingTotal.textContent = money(total);
    }

    const floatingCart = $("open-cart");

    if (floatingCart) {
      floatingCart.hidden = count === 0;
    }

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
                type="button"
                data-qty="${escapeHTML(p.id)}"
                data-delta="-1"
              >−</button>

              <b>${qty}</b>

              <button
                type="button"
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

    document.querySelectorAll(".filter").forEach(b => {
      b.classList.toggle("active", b === button);
    });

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
      (cart.get(id) || 0) +
      Number(button.dataset.delta);

    if (next <= 0) {
      cart.delete(id);
    } else if (p && next <= Number(p.stock)) {
      cart.set(id, next);
    } else {
      toast("Stok tidak mencukupi.");
    }

    renderCart();
  });

  // =====================================================
  // DELIVERY DAN PICK UP
  // =====================================================

  function updateDeliveryFields() {
    const isDelivery =
      $("fulfillment").value === "Delivery";

    $("delivery-fields").hidden = !isDelivery;
    $("address").required = isDelivery;

    document.querySelectorAll(".fulfillment-card").forEach(card => {
      const selected =
        card.dataset.value === $("fulfillment").value;

      card.classList.toggle("active", selected);
      card.setAttribute("aria-pressed", String(selected));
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

  // =====================================================
  // VALIDASI CHECKOUT
  // =====================================================

  function validateCheckout(data, proofFile) {
    const name = String(data.get("name") || "").trim();
    const phone = String(data.get("phone") || "").trim();

    const fulfillment =
      String(data.get("fulfillment") || "");

    const address =
      String(data.get("address") || "").trim();

    const mapsUrl =
      String(data.get("maps_url") || "").trim();

    const note =
      String(data.get("note") || "").trim();

    const paymentMethodId =
      $("payment-method").value;

    if (!cart.size) {
      toast("Keranjang masih kosong.");
      return null;
    }

    if (!wa) {
      toast("Nomor WhatsApp belum dikonfigurasi.");
      return null;
    }

    if (!paymentMethodId) {
      toast("Silakan pilih metode pembayaran.");
      return null;
    }

    if (!paymentMethods.some(
      method => String(method.id) === String(paymentMethodId)
    )) {
      toast("Metode pembayaran tidak valid. Muat ulang halaman.");
      return null;
    }

    if (!proofFile) {
      toast("Silakan unggah bukti pembayaran.");
      $("payment-proof").focus();
      return null;
    }

    const allowedTypes = [
      "image/jpeg",
      "image/png",
      "image/webp",
      "application/pdf"
    ];

    if (!allowedTypes.includes(proofFile.type)) {
      toast("Format bukti pembayaran harus JPG, PNG, WEBP, atau PDF.");
      return null;
    }

    if (proofFile.size > 5 * 1024 * 1024) {
      toast("Ukuran bukti pembayaran maksimal 5 MB.");
      return null;
    }

    if (!name || !phone) {
      toast("Nama dan nomor WhatsApp wajib diisi.");
      return null;
    }

    if (fulfillment === "Delivery" && !address) {
      toast("Alamat pengantaran wajib diisi.");
      $("address").focus();
      return null;
    }

    if (fulfillment === "Delivery" && mapsUrl) {
      try {
        const parsed = new URL(mapsUrl);

        if (!["http:", "https:"].includes(parsed.protocol)) {
          throw new Error("URL tidak valid");
        }
      } catch {
        toast("Link Google Maps tidak valid.");
        $("maps-url").focus();
        return null;
      }
    }

    const items = [...cart.entries()].map(
      ([id, quantity]) => ({
        product_id: id,
        quantity
      })
    );

    const lines = [...cart.entries()].map(([id, qty]) => {
      const p = products.find(
        x => String(x.id) === String(id)
      );

      return p
        ? `${p.name} x ${qty} — ${money(Number(p.price) * qty)}`
        : "";
    }).filter(Boolean);

    const selectedPayment = paymentMethods.find(
      m => String(m.id) === String(paymentMethodId)
    );

    return {
      name,
      phone,
      fulfillment,
      address,
      mapsUrl,
      note,
      paymentMethodId,
      paymentName: selectedPayment?.display_name || "-",
      items,
      lines,
      proofFile
    };
  }

  // =====================================================
  // MEMBUAT PESANAN
  // =====================================================

  async function createOrder(checkout) {
    const { data: order, error } = await supabase.rpc(
      "create_customer_order",
      {
        p_customer_name: checkout.name,
        p_customer_phone: checkout.phone,
        p_order_type: checkout.fulfillment,
        p_address:
          checkout.fulfillment === "Delivery"
            ? checkout.address
            : null,
        p_maps_url:
          checkout.fulfillment === "Delivery" && checkout.mapsUrl
            ? checkout.mapsUrl
            : null,
        p_notes: checkout.note || null,
        p_items: checkout.items,
        p_payment_method_id: checkout.paymentMethodId
      }
    );

    if (error) {
      console.error("Create order error:", error);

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

    const extension = (
      checkout.proofFile.name.split(".").pop() || "file"
    ).toLowerCase().replace(/[^a-z0-9]/g, "");

    const proofPath =
      `${order.order_id}/${createUniqueId()}.${extension || "file"}`;

    return {
      ...checkout,
      order,
      proofPath
    };
  }

  // =====================================================
  // UPLOAD DAN PENGIRIMAN BUKTI PEMBAYARAN
  // =====================================================

  async function submitPaymentProof(checkout) {
    const { error: uploadError } = await supabase.storage
      .from("payment-proofs")
      .upload(
        checkout.proofPath,
        checkout.proofFile,
        {
          cacheControl: "3600",
          upsert: false,
          contentType: checkout.proofFile.type
        }
      );

    if (uploadError) {
      console.warn(
        "Upload bukti pembayaran:",
        uploadError
      );

      // RPC tetap dicoba. Server akan menentukan
      // apakah file bukti pembayaran tersedia dan valid.
    }

    const { data: paymentResult, error: paymentError } =
      await supabase.rpc(
        "submit_payment_proof",
        {
          p_order_id: checkout.order.order_id,
          p_customer_phone: checkout.phone,
          p_proof_path: checkout.proofPath
        }
      );

    if (
      paymentError ||
      !paymentResult ||
      !paymentResult.success
    ) {
      console.error(
        "Submit payment proof:",
        paymentError
      );

      const detail = paymentError?.message
        ? ` ${paymentError.message}`
        : "";

      throw new Error(
        "Pesanan sudah tersimpan, tetapi bukti pembayaran belum berhasil diproses." +
        detail
      );
    }

    return paymentResult;
  }

  // =====================================================
  // PESAN WHATSAPP
  // =====================================================

  function buildWhatsAppMessage(checkout) {
    const order = checkout.order;

    return [
      `Halo ${config.storeName || "Minci"}, saya sudah membuat pesanan.`,
      "",
      `Nomor pesanan: ${order.order_number}`,
      `Nama: ${checkout.name}`,
      `WhatsApp: ${checkout.phone}`,
      `Pesanan: ${checkout.fulfillment}`,
      `Pembayaran: ${checkout.paymentName}`,
      "Status pembayaran: Menunggu verifikasi admin",
      "Bukti pembayaran: Sudah diunggah",
      checkout.note ? `Catatan: ${checkout.note}` : "",
      "",
      "RINCIAN PESANAN",
      ...checkout.lines,
      `Subtotal: ${money(order.subtotal)}`,
      `Ongkos kirim: ${
        checkout.fulfillment === "Pick up"
          ? money(0)
          : "Menunggu konfirmasi admin"
      }`,
      `Total sementara: ${money(order.total)}`,
      "",
      "Mohon konfirmasi pesanan saya. Terima kasih."
    ].filter(Boolean).join("\n");
  }

  function buildLocationMessage(checkout) {
    return [
      "LOKASI PENGANTARAN ACISELBITES",
      "",
      `Alamat: ${checkout.address}`,
      checkout.mapsUrl
        ? `Link Google Maps: ${checkout.mapsUrl}`
        : "",
      "",
      "Mohon gunakan informasi ini untuk pengantaran pesanan."
    ].filter(Boolean).join("\n");
  }

  // =====================================================
  // SELESAIKAN CHECKOUT
  // =====================================================

  function finishCheckout(checkout, waWindow) {
    const waUrl =
      `https://wa.me/${wa}?text=${encodeURIComponent(
        buildWhatsAppMessage(checkout)
      )}`;

    const waLocationUrl =
      `https://wa.me/${wa}?text=${encodeURIComponent(
        buildLocationMessage(checkout)
      )}`;

    cart.clear();

    renderCart();

    $("checkout").reset();

    updateDeliveryFields();

    if (paymentMethods.length) {
      selectPaymentMethod(paymentMethods[0].id);
    }

    $("cart-dialog").close();

    toast(
      `Pesanan ${checkout.order.order_number} berhasil dibuat. Bukti pembayaran menunggu verifikasi admin.`
    );

    if (waWindow) {
      waWindow.location.href = waUrl;
    } else {
      window.location.href = waUrl;
    }

    if (checkout.fulfillment === "Delivery") {
      const oldButton = $("send-location-button");

      if (oldButton) {
        oldButton.remove();
      }

      const locationButton =
        document.createElement("a");

      locationButton.id = "send-location-button";
      locationButton.href = waLocationUrl;
      locationButton.target = "_blank";
      locationButton.rel = "noopener";
      locationButton.textContent = "Kirim Lokasi ke Minci";

      locationButton.style.cssText = `
        position:fixed;
        bottom:75px;
        left:50%;
        transform:translateX(-50%);
        z-index:9999;
        background:#263d30;
        color:white;
        padding:14px 22px;
        border-radius:12px;
        text-decoration:none;
        font-weight:800;
        box-shadow:0 5px 20px #0003;
        white-space:nowrap;
      `;

      document.body.appendChild(locationButton);

      locationButton.addEventListener("click", () => {
        locationButton.remove();
      });
    }

    pendingCheckout = null;
  }

  // =====================================================
  // CHECKOUT UTAMA
  // =====================================================

  $("checkout").addEventListener(
    "submit",
    async event => {
      event.preventDefault();

      if (submitting) return;

      const form = event.currentTarget;

      const submitButton = form.querySelector(
        'button[type="submit"]'
      );

      let waWindow = null;

      submitting = true;

      submitButton.disabled = true;

      try {
        let checkout;

        if (pendingCheckout) {
          checkout = pendingCheckout;

          toast(
            `Melanjutkan proses pesanan ${checkout.order.order_number}...`
          );
        } else {
          if (!cart.size) {
            throw new Error("Keranjang masih kosong.");
          }

          if (!wa) {
            throw new Error(
              "Nomor WhatsApp belum dikonfigurasi."
            );
          }

          const data = new FormData(form);

          const validated = validateCheckout(
            data,
            $("payment-proof").files[0]
          );

          if (!validated) {
            return;
          }

          submitButton.textContent =
            "Menyimpan pesanan...";

          waWindow = window.open("about:blank", "_blank");

          checkout = await createOrder(validated);

          pendingCheckout = checkout;
        }

        submitButton.textContent =
          "Mengirim bukti pembayaran...";

        await submitPaymentProof(checkout);

        finishCheckout(checkout, waWindow);

      } catch (error) {
        console.error("Checkout:", error);

        if (waWindow) {
          waWindow.close();
        }

        if (pendingCheckout) {
          toast(
            `Pesanan ${pendingCheckout.order.order_number} sudah tersimpan. ` +
            "Bukti pembayaran belum selesai diproses. " +
            "Jangan membuat pesanan baru. Tekan tombol checkout lagi untuk mencoba kembali."
          );
        } else {
          toast(
            error.message && error.message.length < 220
              ? error.message
              : "Pesanan gagal disimpan. Silakan coba lagi."
          );
        }

      } finally {
        submitting = false;

        submitButton.disabled = false;

        submitButton.textContent = pendingCheckout
          ? "Coba kirim bukti pembayaran lagi"
          : "Buat pesanan";
      }
    }
  );

  // =====================================================
  // INISIALISASI
  // =====================================================

  renderCart();

  loadStoreLogo();
  loadProducts();
  loadPaymentMethods();

})();
