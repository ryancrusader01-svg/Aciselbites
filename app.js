
(() => {
  const config = window.ACISELBITES_CONFIG || {};
  const wa = String(config.whatsappNumber || "").replace(/\D/g, "");

  const supabase = window.supabase.createClient(
    config.supabaseUrl,
    config.supabaseAnonKey
  );

  let products = [];
  const cart = new Map();
  let category = "Semua";

  const $ = id => document.getElementById(id);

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

  $("year").textContent = new Date().getFullYear();

  function getImageUrl(path) {
    if (!path) return "";

    return supabase.storage
      .from("product-images")
      .getPublicUrl(path).data.publicUrl;
  }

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
                <p class="description">${escapeHTML(p.description || "")}</p>
                <div class="stock ${stock <= 0 ? "out" : ""}">
                  ${stock > 0 ? `Stok tersedia: ${stock}` : "Stok habis"}
                </div>
                <div class="product-bottom">
                  <b class="price">${money(p.price)}</b>
                  <button class="add" data-add="${id}" ${stock <= 0 ? "disabled" : ""}>
                    ${stock > 0 ? "+ Tambah" : "Habis"}
                  </button>
                </div>
              </div>
            </article>
          `;
        }).join("")
      : '<div class="empty">Belum ada produk tersedia.</div>';
  }

  function totals() {
    let count = 0;
    let total = 0;

    for (const [id, qty] of cart) {
      const p = products.find(x => String(x.id) === String(id));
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
        p: products.find(p => String(p.id) === String(id)),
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
              <button data-qty="${escapeHTML(p.id)}" data-delta="-1">−</button>
              <b>${qty}</b>
              <button data-qty="${escapeHTML(p.id)}" data-delta="1">+</button>
            </div>
          </div>
        `).join("")
      : '<p class="muted">Keranjang masih kosong.</p>';

    totals();
  }

  $("products").addEventListener("click", e => {
    const button = e.target.closest("[data-add]");
    if (!button) return;

    const id = button.dataset.add;
    const p = products.find(x => String(x.id) === id);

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

  $("filters").addEventListener("click", e => {
    const button = e.target.closest("[data-category]");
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

  $("close-cart").addEventListener("click", () =>
    $("cart-dialog").close()
  );

  $("cart-items").addEventListener("click", e => {
    const button = e.target.closest("[data-qty]");
    if (!button) return;

    const id = button.dataset.qty;
    const p = products.find(x => String(x.id) === id);
    const next = (cart.get(id) || 0) + Number(button.dataset.delta);

    if (next <= 0) {
      cart.delete(id);
    } else if (p && next <= Number(p.stock)) {
      cart.set(id, next);
    } else {
      toast("Stok tidak mencukupi.");
    }

    renderCart();
  });

  $("checkout").addEventListener("submit", e => {
    e.preventDefault();

    if (!cart.size) {
      toast("Keranjang masih kosong.");
      return;
    }

    if (!wa) {
      toast("Nomor WhatsApp belum dikonfigurasi.");
      return;
    }

    const data = new FormData(e.currentTarget);

    const name = String(data.get("name") || "").trim();
    const phone = String(data.get("phone") || "").trim();
    const fulfillment = String(data.get("fulfillment") || "");
    const note = String(data.get("note") || "").trim();

    const lines = [...cart.entries()].map(([id, qty]) => {
      const p = products.find(x => String(x.id) === String(id));
      return `${p.name} x ${qty} — ${money(p.price * qty)}`;
    });

    const total = totals().total;

    const message = [
      `Halo ${config.storeName || "ACISELBITES"}, saya ingin memesan:`,
      `Nama: ${name}`,
      `WhatsApp: ${phone}`,
      `Metode: ${fulfillment}`,
      note ? `Alamat/Catatan: ${note}` : "",
      "",
      "RINCIAN PESANAN",
      ...lines,
      `TOTAL: ${money(total)}`,
      "Mohon konfirmasi pesanan saya. Terima kasih."
    ].filter(Boolean).join("\n");

    window.open(
      `https://wa.me/${wa}?text=${encodeURIComponent(message)}`,
      "_blank",
      "noopener"
    );
  });

  let toastTimer;

  function toast(message) {
    const el = $("toast");
    el.textContent = message;
    el.classList.add("show");

    clearTimeout(toastTimer);

    toastTimer = setTimeout(() => {
      el.classList.remove("show");
    }, 2200);
  }

  renderCart();
  loadProducts();
})();
