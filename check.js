(() => {
  const form = document.getElementById("check");
  const box = document.getElementById("result");
  const note = document.getElementById("checkNote");
  const limit = 2000;
  const pause = (ms) => new Promise((r) => setTimeout(r, ms));
  const clean = (v) => v.trim().toLowerCase().replace(/^https?:\/\//, "").replace(/^www\./, "").replace(/[/?#].*$/, "");
  const strip = (h) => (h || "").replace(/<script[\s\S]*?<\/script>/gi, " ").replace(/<style[\s\S]*?<\/style>/gi, " ").replace(/<[^>]+>/g, " ").replace(/&nbsp;/g, " ").replace(/&amp;/g, "&").replace(/\s+/g, " ").trim();
  const esc = (s) => String(s).replace(/[&<>"']/g, (c) => ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&#39;" })[c]);
  const fmt = (n) => n.toLocaleString("en-US");
  const say = (html) => { note.innerHTML = html; };

  const read = async (url) => {
    const res = await fetch(url, { headers: { accept: "application/json" } });
    if (!res.ok) throw new Error(String(res.status));
    return res.json();
  };

  const find = async (store) => {
    for (const host of [store, `www.${store}`]) {
      try {
        const meta = await read(`https://${host}/meta.json`);
        if (meta && meta.myshopify_domain) return { host, meta };
      } catch (e) {}
    }
    return null;
  };

  const label = (p, v) => `${p.title}${v && v.title !== "Default Title" ? ` / ${v.title}` : ""}`;

  const shipped = (p) => p.variants.some((v) => v.requires_shipping !== false);
  const bag = (t) => new Set(t.toLowerCase().match(/[a-z0-9]{3,}/g) || []);
  const alike = (a, b) => {
    const x = bag(a);
    const y = bag(b);
    if (!x.size || !y.size) return 0;
    let both = 0;
    x.forEach((w) => { if (y.has(w)) both++; });
    return both / Math.min(x.size, y.size);
  };

  const audit = (all) => {
    const products = all.filter(shipped);
    const issues = { sku: [], copied: [], same: [], empty: [], photo: [], zero: [] };
    const skus = new Map();
    products.forEach((p) => p.variants.forEach((v) => {
      if (v.requires_shipping === false) return;
      const code = (v.sku || "").trim();
      if (!code) return;
      if (!skus.has(code)) skus.set(code, []);
      skus.get(code).push({ p, v });
    }));
    skus.forEach((list, code) => { if (list.length > 1) issues.sku.push({ code, list }); });

    const bodies = new Map();
    products.forEach((p) => {
      const body = strip(p.body_html);
      const open = p.variants.some((v) => v.available);
      if (!body && open) issues.empty.push({ p });
      if (open && !(p.images || []).length) issues.photo.push({ p });
      if (open && p.variants.some((v) => v.available && Number(v.price) === 0)) issues.zero.push({ p });
      if (body.length >= 80) {
        const key = body.toLowerCase();
        if (!bodies.has(key)) bodies.set(key, []);
        bodies.get(key).push(p);
      }
    });
    bodies.forEach((list) => { if (list.length > 1 && new Set(list.map((p) => p.title)).size > 1) issues.same.push({ list }); });

    const family = (t) => t.toLowerCase().split(/\s+/).slice(0, 3).join(" ");
    const words = (t) => t.match(/\b[A-Z][a-zA-Z'-]{3,}\b/g) || [];
    products.forEach((p) => {
      const body = strip(p.body_html);
      if (!body) return;
      const siblings = products.filter((q) => q !== p && family(q.title) === family(p.title));
      if (!siblings.length) return;
      const own = words(p.title).filter((w) => !siblings.some((q) => words(q.title).includes(w)));
      if (!own.length || own.some((w) => new RegExp(`\\b${w}\\b`, "i").test(body))) return;
      for (const q of siblings) {
        if (alike(body, strip(q.body_html)) < 0.7) continue;
        const theirs = words(q.title).filter((w) => !words(p.title).includes(w));
        const hit = theirs.find((w) => new RegExp(`\\b${w}\\b`).test(body));
        if (hit) { issues.copied.push({ p, q, hit }); break; }
      }
    });
    const pairs = new Set(issues.copied.map((c) => [c.p.id, c.q.id].sort().join("-")));
    issues.same = issues.same.filter((g) => !(g.list.length === 2 && pairs.has([g.list[0].id, g.list[1].id].sort().join("-"))));
    return issues;
  };

  const kinds = [
    { key: "sku", title: "Two items, one SKU", why: "Packing slips, shipping apps and stock sync read the SKU, so they treat both as one item. Fine only if both are truly the same item." },
    { key: "copied", title: "Page describes another product", why: "The page was copied from another product and still names it." },
    { key: "same", title: "Same description on several pages", why: "Shoppers cannot tell the items apart, and Google sees duplicate pages." },
    { key: "empty", title: "In stock, no description", why: "A page with no words sells less and rarely shows up on Google." },
    { key: "zero", title: "In stock at $0", why: "Check that this is on purpose." },
    { key: "photo", title: "In stock, no photo", why: "Shoppers rarely buy what they cannot see." },
  ];

  const link = (host, p) => `<a href="https://${esc(host)}/products/${esc(p.handle)}" target="_blank" rel="noopener">${esc(p.title)}</a>`;

  const row = (kind, item, host) => {
    if (kind === "sku") return `<li><span class="code">${esc(item.code)}</span> ${item.list.slice(0, 4).map((x) => `<a href="https://${esc(host)}/products/${esc(x.p.handle)}" target="_blank" rel="noopener">${esc(label(x.p, x.v))}</a>`).join(" · ")}${item.list.length > 4 ? ` · and ${item.list.length - 4} more` : ""}</li>`;
    if (kind === "copied") return `<li>${link(host, item.p)} <span class="soft">mentions "${esc(item.hit)}", from</span> ${link(host, item.q)}</li>`;
    if (kind === "same") return `<li>${item.list.slice(0, 4).map((p) => link(host, p)).join(" · ")}${item.list.length > 4 ? ` · and ${item.list.length - 4} more` : ""}</li>`;
    return `<li>${link(host, item.p)}</li>`;
  };

  const render = (host, meta, products, issues) => {
    const total = kinds.reduce((n, k) => n + issues[k.key].length, 0);
    const shown = kinds.filter((k) => issues[k.key].length);
    const name = esc(meta.name || host);
    const scope = meta.published_products_count > products.length ? `the first ${fmt(products.length)} of ${fmt(meta.published_products_count)} products` : `${fmt(products.length)} products`;
    if (!total) {
      box.innerHTML = `<div class="wrap"><h2>${name}: no problems found</h2><p class="lede">Catalog Medic checked ${scope}. Nice work.</p></div>`;
      return;
    }
    box.innerHTML = `<div class="wrap">
      <h2>${name}: ${fmt(total)} problem${total > 1 ? "s" : ""} found</h2>
      <p class="soft">Checked ${scope} on ${esc(host)}.</p>
      <div class="kpis">${shown.map((k) => `<a class="kpi" href="#k-${k.key}"><span class="n">${fmt(issues[k.key].length)}</span><span class="l">${esc(k.title)}</span></a>`).join("")}</div>
      <div class="fix"><div><strong>Want them fixed?</strong> Every fix and a rewrite of the weak pages, in one file you import. Back in 24 hours.</div><button class="cta" type="button" id="fixAll">${total > 1 ? `Fix all ${fmt(total)}` : "Fix it"}, $299</button></div>
      ${shown.map((k) => `<div class="group" id="k-${k.key}"><h3>${esc(k.title)} <span class="soft">${fmt(issues[k.key].length)}</span></h3><p class="soft">${esc(k.why)}</p><ul>${issues[k.key].slice(0, 25).map((i) => row(k.key, i, host)).join("")}</ul>${issues[k.key].length > 25 ? `<p class="soft">And ${fmt(issues[k.key].length - 25)} more.</p>` : ""}</div>`).join("")}
    </div>`;
    document.getElementById("fixAll").addEventListener("click", () => {
      const buy = document.getElementById("buy");
      buy.store.value = host;
      buy.scrollIntoView({ behavior: "smooth", block: "center" });
      buy.requestSubmit();
    });
  };

  const run = async (store) => {
    const button = form.querySelector("button");
    button.disabled = true;
    box.hidden = true;
    say("Looking for the store...");
    try {
      const found = await find(store);
      if (!found) {
        say(`Catalog Medic could not read <strong>${esc(store)}</strong>. It works with Shopify stores. Try the address shoppers use, like yourstore.com.`);
        return;
      }
      const { host, meta } = found;
      const products = [];
      for (let page = 1; products.length < limit; page++) {
        say(`Reading products: ${fmt(products.length)} of ${fmt(Math.min(meta.published_products_count || 0, limit))}`);
        const data = await read(`https://${host}/products.json?limit=250&page=${page}`);
        const batch = data.products || [];
        products.push(...batch);
        if (batch.length < 250) break;
        await pause(350);
      }
      say("");
      render(host, meta, products.slice(0, limit), audit(products.slice(0, limit)));
      box.hidden = false;
      box.scrollIntoView({ behavior: "smooth", block: "start" });
      history.replaceState(null, "", `?store=${encodeURIComponent(host.replace(/^www\./, ""))}`);
    } catch (e) {
      say("The store stopped answering. Please try again in a minute.");
    } finally {
      button.disabled = false;
    }
  };

  form.addEventListener("submit", (event) => {
    event.preventDefault();
    const store = clean(form.site.value);
    if (!/^[a-z0-9-]+(\.[a-z0-9-]+)+$/.test(store)) { say("Please enter your store address, like yourstore.com."); form.site.focus(); return; }
    run(store);
  });

  if (new URLSearchParams(location.search).get("paid") === "1") say("<strong>Payment received, thank you.</strong> Your fixes arrive by email within 24 hours.");
  const preset = new URLSearchParams(location.search).get("store");
  if (preset) {
    form.site.value = clean(preset);
    run(clean(preset));
  }
})();
