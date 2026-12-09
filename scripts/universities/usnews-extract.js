// US News Best Global Universities: manual capture helper.
//
// usnews.com rejects scripted downloads, so the table is read in a normal
// browser, 10 schools per page:
//
//   1. Open https://www.usnews.com/education/best-global-universities/rankings?page=1
//   2. Paste COLLECT into the devtools console. It stores the schools from
//      eligible countries in localStorage.
//   3. Repeat for ?page=2 ... ?page=101 (rank 1,000 ends around page 100).
//   4. Paste DUMP and save the output as data/raw/usnews-2026.tsv.
//
// Ranks past 999 display as "#1,001"; those rows are dropped by DUMP.


// COLLECT
(() => {
  const OK = /^(Austria|Belgium|Bulgaria|Croatia|Cyprus|Czech Republic|Czechia|Denmark|Estonia|Finland|France|Germany|Greece|Hungary|Ireland|Italy|Latvia|Lithuania|Luxembourg|Malta|Netherlands|Poland|Portugal|Romania|Slovakia|Slovak Republic|Slovenia|Sweden|Iceland|Liechtenstein|Norway|Switzerland|Spain|Dominican Republic|United Kingdom|Canada|Australia|New Zealand|United States)$/;
  const rows = [...document.querySelectorAll("main h2")]
    .filter((h) => !h.textContent.includes("Here are"))
    .map((h) => {
      let c = h;
      for (let i = 0; i < 8 && c; i++) {
        c = c.parentElement;
        if (c && c.innerText.includes("Global Score")) break;
      }
      const t = c ? c.innerText : "";
      const loc = t.split("\n").find((l) => l.includes("|")) || "";
      const r = (t.match(/#(\d+)/) || [])[1] || "";
      return { n: h.textContent.trim(), c: loc.split("|")[0], r };
    });
  const s = JSON.parse(localStorage.getItem("usn") || "{}");
  for (const o of rows) if (OK.test(o.c)) s[o.n] = o;
  localStorage.setItem("usn", JSON.stringify(s));
  return `${location.search}: total=${Object.keys(s).length}`;
})();

// DUMP
(() => {
  const s = Object.values(JSON.parse(localStorage.getItem("usn")))
    .filter((o) => o.r !== "1" || o.n === "Harvard University")
    .sort((a, b) => a.r - b.r);
  return "rank\tcountry\tname\n" + s.map((o) => `${o.r}\t${o.c}\t${o.n}`).join("\n");
})();
