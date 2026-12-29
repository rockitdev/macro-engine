// Runs on a product page, in the browser that already has it open, and hands
// back what the importer reads: structured data, headings, and all the text,
// including text in closed tabs (where many shops keep the nutrition label).
// Used by the "Add to Kitchen" Shortcut, which supplies completion().
(function () {
  var text = [], size = 0, LIMIT = 400000, skip = /^(SCRIPT|STYLE|NOSCRIPT|TEMPLATE|SVG)$/i;
  function walk(node) {
    if (size > LIMIT) return;
    if (node.nodeType === 3) {
      var t = node.data.replace(/\s+/g, " ").trim();
      if (t) { text.push(t); size += t.length + 1; }
      return;
    }
    if (node.nodeType !== 1 && node.nodeType !== 11) return;
    if (node.nodeName && skip.test(node.nodeName)) return;
    if (node.shadowRoot) walk(node.shadowRoot);
    for (var c = node.firstChild; c; c = c.nextSibling) walk(c);
  }
  walk(document.body);
  var meta = {};
  document.querySelectorAll("meta[content]").forEach(function (m) {
    var key = m.getAttribute("property") || m.getAttribute("name") || m.getAttribute("itemprop");
    if (key && /title|site_name|brand|gtin|upc|ean/i.test(key)) meta[key.toLowerCase()] = m.content.slice(0, 300);
  });
  var h1 = document.querySelector("h1");
  completion(JSON.stringify({
    url: location.href,
    title: document.title,
    h1: h1 ? h1.textContent.replace(/\s+/g, " ").trim() : "",
    meta: meta,
    ld: Array.prototype.map.call(document.querySelectorAll('script[type="application/ld+json"]'),
      function (s) { return s.textContent; })
      .filter(function (s) { return s.indexOf("Product") >= 0 && s.length < 300000; }).slice(0, 4),
    text: text.join("\n")
  }));
})();
