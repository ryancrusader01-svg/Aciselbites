(() => {
  const config = window.ACISELBITES_CONFIG || {};
  const wa = String(config.whatsappNumber || "").replace(/[^0-9]/g, "");
  const products = [
    {id:"egg",name:"EGG WANPAKU",category:"Camilan",price:18000,stock:0,description:"Roti, telur, wortel, timun, tomat, selada, dan saus.",emoji:"🥪"},
    {id:"sausage",name:"SAUSAGE WANPAKU",category:"Camilan",price:20000,stock:0,description:"Roti, sosis, wortel, timun, tomat, selada, dan saus.",emoji:"🌭"},
    {id:"chicken",name:"CHICKEN WANPAKU",category:"Camilan",price:24000,stock:0,description:"Roti, ayam, wortel, timun, tomat, selada, dan saus.",emoji:"🍗"},
    {id:"beef",name:"BEEF WANPAKU",category:"Camilan",price:26000,stock:0,description:"Roti, daging, sayuran segar, dan saus.",emoji:"🥩"}
  ];
  const cart = new Map();
  let category = "Semua";
  const $ = id => document.getElementById(id);
  const money = n => new Intl.NumberFormat("id-ID",{style:"currency",currency:"IDR",maximumFractionDigits:0}).format(n);
  $("year").textContent = new Date().getFullYear();
  function render() {
    const q = $("search").value.trim().toLowerCase();
    const list = products.filter(p => (category==="Semua" || p.category===category) && (p.name.toLowerCase().includes(q)||p.description.toLowerCase().includes(q)));
    $("menu-count").textContent = `${list.length} menu`;
    $("products").innerHTML = list.length ? list.map(p => `<article class="product"><div class="product-photo">${p.emoji}</div><div class="product-info"><span class="category">${p.category}</span><h3>${p.name}</h3><p class="description">${p.description}</p><div class="stock ${p.stock===0?"out":""}">${p.stock>0?`Stok tersedia: ${p.stock}`:"Stok belum tersedia"}</div><div class="product-bottom"><b class="price">${money(p.price)}</b><button class="add" data-add="${p.id}" ${p.stock===0?"disabled":""}>${p.stock===0?"Habis":"+ Tambah"}</button></div></div></article>`).join("") : `<div class="empty">Menu tidak ditemukan.</div>`;
  }
  function totals() {
    let count=0,total=0;
    for(const [id,qty] of cart){const p=products.find(x=>x.id===id);if(p){count+=qty;total+=p.price*qty;}}
    $("cart-count").textContent=count;$("cart-total").textContent=money(total);
    return {count,total};
  }
  function renderCart() {
    const lines=[...cart.entries()].map(([id,qty])=>({p:products.find(p=>p.id===id),qty})).filter(x=>x.p);
    $("cart-items").innerHTML=lines.length?lines.map(({p,qty})=>`<div class="cart-line"><div><b>${p.name}</b><small>${money(p.price)} / item</small></div><div class="qty"><button data-qty="${p.id}" data-delta="-1" aria-label="Kurangi">−</button><b>${qty}</b><button data-qty="${p.id}" data-delta="1" aria-label="Tambah">+</button></div></div>`).join(""):`<p class="muted">Keranjang masih kosong.</p>`;
    totals();
  }
  $("products").addEventListener("click",e=>{const id=e.target.dataset.add;if(!id)return;const p=products.find(x=>x.id===id);if(!p||p.stock<1)return;cart.set(id,(cart.get(id)||0)+1);renderCart();toast("Menu ditambahkan.");});
  $("filters").addEventListener("click",e=>{const b=e.target.closest("[data-category]");if(!b)return;category=b.dataset.category;document.querySelectorAll(".filter").forEach(x=>x.classList.toggle("active",x===b));render();});
  $("search").addEventListener("input",render);
  $("open-cart").addEventListener("click",()=>{$("cart-dialog").showModal();renderCart();});
  $("close-cart").addEventListener("click",()=>$("cart-dialog").close());
  $("cart-items").addEventListener("click",e=>{const b=e.target.closest("[data-qty]");if(!b)return;const id=b.dataset.qty,next=(cart.get(id)||0)+Number(b.dataset.delta);if(next<=0)cart.delete(id);else cart.set(id,next);renderCart();});
  $("checkout").addEventListener("submit",e=>{
    e.preventDefault();if(!cart.size){toast("Keranjang masih kosong.");return;}
    if(!wa){toast("Nomor WhatsApp toko belum dikonfigurasi.");return;}
    const data=new FormData(e.currentTarget),name=String(data.get("name")||"").trim(),phone=String(data.get("phone")||"").trim(),fulfillment=String(data.get("fulfillment")||""),note=String(data.get("note")||"").trim();
    const lines=[...cart.entries()].map(([id,qty])=>{const p=products.find(x=>x.id===id);return `${p.name} x ${qty} — ${money(p.price*qty)}`;});
    const total=totals().total;
    const message=[`Halo ${config.storeName||"ACISELBITES"}, saya ingin memesan:`,`Nama: ${name}`,`WhatsApp: ${phone}`,`Metode: ${fulfillment}`,note?`Alamat/Catatan: ${note}`:"","RINCIAN PESANAN",...lines,`TOTAL: ${money(total)}`,"Mohon konfirmasi ketersediaan dan pembayaran. Terima kasih."].filter(Boolean).join("\n");
    window.open(`https://wa.me/${wa}?text=${encodeURIComponent(message)}`,"_blank","noopener");
  });
  let toastTimer;function toast(message){const el=$("toast");el.textContent=message;el.classList.add("show");clearTimeout(toastTimer);toastTimer=setTimeout(()=>el.classList.remove("show"),2200);}
  render();renderCart();
})();