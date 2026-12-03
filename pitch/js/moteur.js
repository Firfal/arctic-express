/* =====================================================================
   MOTEUR DU DECK (générique, ne pas modifier pour un projet : tout ce qui
   change d'un projet à l'autre est dans contenu.js, jetons.css, diapos.css)
   Hérité des decks Pullback (screenpipe, oct. 2026), LegumiPAT (Hack the
   Fork, nov. 2026) et PapAI (H x 42AI, nov. 2026).
   - changement de diapo « Magic Move » (View Transitions API) : titre,
     grand chiffre, écran et téléphone glissent d'une diapo à la suivante ;
     variante « Coupe » (touche T) ;
   - v2 : le texte se dépose sans rebond (.r, --pose / --ease) ; un seul
     objet héros atterrit (.r.atterrit, --atterrit) ; ligne de progression ;
   - v2 : types « revelation » (le waouh : contexte, indice, révélation) et
     « contraste » (avant → après dans le même cadre) ; Magic Move dont la
     durée suit la distance ; logo hors des diapos de contenu ; mot
     déclencheur (etapes[k].mot) surligné dans le prompteur ;
   - étapes dans une diapo (GSAP) : caméra sur la capture ou l'écran HTML,
     chiffres qui se construisent, fondu entre écrans ;
   - préchauffage, ?from=N#M et ?freeze=ms pour vérifier une transition,
     ?statique pour l'export, ?apercu pour le présentateur (P).
   ===================================================================== */
(() => {
  "use strict";

  const DIAPOS = window.DIAPOS, CAPTURES = window.CAPTURES || {}, PARCOURS = window.PARCOURS || [];
  const MARQUE = Object.assign({ nom: "Produit", logo: "", logoTexte: false, logoPartout: false, folio: false, phrase: "", adresse: "", langue: "fr-FR", mention: "Captures de l'application · données de démonstration" }, window.MARQUE || {});
  if (MARQUE.folio) document.documentElement.classList.add("avec-folio");
  const params = new URLSearchParams(location.search);
  const APERCU = params.has("apercu");
  const STATIQUE = APERCU || params.has("statique");
  if (STATIQUE) document.documentElement.classList.add("statique");
  const calme = matchMedia("(prefers-reduced-motion: reduce)");
  const reduit = () => STATIQUE || calme.matches;

  const scene = document.getElementById("scene");
  const viewport = document.querySelector(".deck-viewport");

  /* === DISPOSITIONS (coordonnées de scène 1920 × 1080). Surcharge possible : window.POSE dans contenu.js === */
  const POSE = Object.assign({
    fenetre: { normal: { x: 820, y: 150, s: 1 }, duo: { x: 760, y: 190, s: .86 } },
    telephone: { seul: { x: 1138, y: 70, s: .9 }, duo: { x: 1500, y: 104, s: .84 } },
    revelation: { x: 920, y: 400, s: .8 }   // où l'écran se pose quand la caméra a reculé ; la phrase héros au-dessus
  }, window.POSE || {});
  const ECRAN = { l: 1440, h: 900 }, FEN = { l: 1000, h: 625 };

  /* === OUTILS === */
  const el = (tag, cls, html) => { const e = document.createElement(tag); if (cls) e.className = cls; if (html != null) e.innerHTML = html; return e; };
  const clamp = (v, a, b) => Math.max(a, Math.min(b, v));
  const fmt = (v, d = 0) => new Intl.NumberFormat(MARQUE.langue, { minimumFractionDigits: d, maximumFractionDigits: d }).format(v).replace(/[  ]/g, " ");
  const texteChiffre = (c, v = c.valeur) => c.texte != null ? c.texte : `${c.prefixe || ""}${fmt(v, c.decimales || 0)}${c.suffixe || ""}`;
  const etats = DIAPOS.map((d) => { let acc = {}; return (d.etapes && d.etapes.length ? d.etapes : [{}]).map((e) => (acc = { ...acc, ...e })); });
  const nbEtapes = (i) => etats[i].length;
  let minuteurs = [];
  let herite = {}; // ce que la diapo précédente montrait déjà (l'élément partagé n'a pas à « entrer »)
  const plusTard = (f, ms) => minuteurs.push(setTimeout(f, ms));
  // Logo : le vrai fichier (MARQUE.logo = "marque/logo/<fichier>.svg"), jamais un symbole redessiné. Un SVG en ligne
  // reste accepté (ancien modèle) mais check_deck.py le signale. logoTexte : le fichier contient déjà le nom.
  const logoHtml = () => !MARQUE.logo ? "" : /^\s*</.test(MARQUE.logo) ? MARQUE.logo : `<img class="logo-img" src="${MARQUE.logo}" alt="${MARQUE.nom}">`;
  const marqueHtml = (avecNom = !MARQUE.logoTexte) => `${logoHtml()}${avecNom || !MARQUE.logo ? `<span>${MARQUE.nom}</span>` : ""}`;
  const coin = () => el("div", "coin r", marqueHtml());

  /* === ÉCRANS : une capture PNG (captures/<id>.png) ou un écran HTML (window.ECRANS[id] ou <template id="ecran-<id>">) === */
  const ECRANS = window.ECRANS || {};
  const sourceHtml = (cap) => ECRANS[cap] != null ? ECRANS[cap] : (document.getElementById(`ecran-${cap}`) || {}).innerHTML;
  const estHtml = (cap) => sourceHtml(cap) != null;
  function mesure(cap) {
    if (CAPTURES[cap]) return CAPTURES[cap];
    return { largeur: ECRAN.l, hauteur: ECRAN.h, ancres: {} };
  }
  // Position d'une ancre : nom déclaré dans le manifeste (captures) ou sélecteur CSS dans l'écran HTML.
  function ancre(cap, nom, noeud) {
    const m = mesure(cap);
    if (m.ancres && m.ancres[nom]) return m.ancres[nom];
    if (noeud) {
      const cible = noeud.querySelector(nom);
      if (cible) { let x = 0, y = 0, n = cible; while (n && n !== noeud) { x += n.offsetLeft; y += n.offsetTop; n = n.offsetParent; } return { x, y, l: cible.offsetWidth, h: cible.offsetHeight }; }
    }
    return null;
  }
  function hauteurDe(cap, noeud) { return noeud && estHtml(cap) ? Math.max(ECRAN.h, noeud.scrollHeight) : mesure(cap).hauteur; }

  /* === CAMÉRA : cadre une ancre de l'écran dans la vue === */
  function camera(cap, vueL, vueH, reglage, noeud) {
    if (!reglage) return { x: 0, y: 0, s: 1 };
    const m = mesure(cap), z = reglage.zoom || 1, visL = vueL / z, visH = vueH / z;
    let gauche = 0, haut = 0;
    const a = reglage.ancre ? ancre(cap, reglage.ancre, noeud) : null;
    if (a) {
      // On cadre depuis le bord gauche de la page tant que l'ancre y tient (jamais une colonne coupée à gauche).
      gauche = a.x + a.l + 40 > visL ? a.x - 40 : 0; haut = a.y - 36;
    } else if (typeof reglage.y === "number") haut = reglage.y;
    gauche = clamp(gauche, 0, Math.max(0, m.largeur - visL));
    haut = clamp(haut, 0, Math.max(0, hauteurDe(cap, noeud) - visH));
    return { x: -gauche * z, y: -haut * z, s: z };
  }

  /* === CONSTRUCTION === */
  const slides = DIAPOS.map((d, i) => {
    const type = d.type || "produit";
    const s = el("section", `slide ${type}${d.classe ? " " + d.classe : ""}`);
    s.setAttribute("aria-label", d.titre ? d.titre.replace(/<[^>]+>/g, " ") : `Diapo ${i + 1} sur ${DIAPOS.length}`);
    const p = {};
    const e0 = etats[i][0];
    // v2 : pas de logo sur les diapos de contenu (Hale : distraction). Exception : d.avecCoin, ou un deck lu sans orateur.
    if (type !== "accroche" && type !== "fin" && (d.avecCoin || (MARQUE.logoPartout && !d.sansCoin))) s.append(coin());
    s.append(el("div", "folio", `${String(i + 1).padStart(2, "0")} / ${DIAPOS.length}`));

    if (type === "accroche") {
      p.groupe = el("div", "groupe");
      // v2 : le surtitre se dépose d'un bloc (la machine à écrire sur un titre est un tic de deck généré).
      const sur = el("div", "surtitre r d1", e0.surtitre || "");
      p.chiffreWrap = el("div", "chiffre-wrap"); p.chiffreWrap.setAttribute("data-heros", ""); // l'objet héros : il atterrit
      p.chiffre = el("span", "chiffre", e0.chiffre ? texteChiffre(e0.chiffre) : "");
      p.chiffreWrap.append(p.chiffre);
      const lw = el("div", "legende-wrap r", `<p class="legende">${e0.legende || ""}</p>`); lw.style.setProperty("--d", "2.3s");
      p.groupe.append(sur, p.chiffreWrap, lw);
      if (e0.source) { const src = el("div", "source r", `Source : ${e0.source}`); src.style.setProperty("--d", "2.6s"); p.groupe.append(src); }
      p.marque = el("div", "marque", `<div class="logo${MARQUE.logoTexte && MARQUE.logo ? " logo-seul" : ""}" data-logo>${marqueHtml(true)}</div>${MARQUE.phrase ? `<p>${MARQUE.phrase}</p>` : ""}`);
      s.append(p.groupe, p.marque);
    } else if (type === "chiffres") {
      p.titre = el("h2", "titre r d1", d.titre);
      const cols = el("div", "colonnes");
      p.colonnes = (e0.colonnes || []).map((c, n) => {
        const col = el("div", "colonne r"); col.style.setProperty("--d", `${.3 + n * .09}s`);
        const ch = el("div", "chiffre", texteChiffre(c.chiffre));
        col.append(ch, el("p", "legende", c.legende)); cols.append(col);
        return { ch, c, n };
      });
      s.append(p.titre, cols);
      if (e0.pied) s.append(el("div", "pied r d6", e0.pied));
    } else if (type === "fin") {
      s.append(el("p", "ligne1 r d1", e0.ligne1 || ""), el("p", "ligne2 r", `<em>${e0.ligne2 || ""}</em>`));
      if (e0.demande) s.append(el("p", "demande r", e0.demande));
      s.append(el("div", "signature r", marqueHtml()));
      if (MARQUE.adresse) s.append(el("div", "adresse r", MARQUE.adresse));
      [[".ligne2", ".9s"], [".demande", "1.9s"], [".signature", "2.2s"], [".adresse", "2.3s"]].forEach(([q, v]) => { const n = s.querySelector(q); if (n) n.style.setProperty("--d", v); });
    } else if (type === "revelation") {
      // LE moment waouh (un par deck) : 0 contexte (une phrase seule) · 1 indice (un détail du produit en très gros plan,
      // ouvert par un masque) · 2 révélation (la caméra recule, l'écran se pose, la phrase héros se dépose, immobilité).
      const der = etats[i][etats[i].length - 1];
      p.ligne = el("p", "rv-ligne", etats[i][0].ligne || "");
      p.cadre = el("div", "rv-cadre"); p.cadre.setAttribute("data-heros", "");
      p.rvEcran = el("div", "ecran"); p.cadre.append(p.rvEcran);
      p.nom = el("h2", "rv-nom", der.nom || d.titre || ""); p.nom.setAttribute("data-titre", "");
      p.rvLegende = el("p", "rv-legende", der.legende || "");
      s.append(p.ligne, p.cadre, p.nom, p.rvLegende);
    } else if (type === "contraste") {
      // Avant → après dans le même cadre : l'écran « après » balaie l'écran « avant » (masque), le chiffre change.
      const t = el("div", "texte"); p.titre = el("h2", "titre r d1", d.titre || ""); t.append(p.titre); s.append(t);
      p.chiffreWrap = el("div", "chiffre-wrap"); p.legendeWrap = el("div", "legende-wrap");
      const av = etats[i][0].avant || {}, ap = (etats[i].find((x) => x.apres) || {}).apres || {};
      p.cadre = el("div", "cx-cadre"); p.cadre.setAttribute("data-heros", "");
      p.avant = el("div", "cx-couche cx-avant"); p.avEcran = el("div", "ecran"); p.avant.append(p.avEcran, el("span", "cx-etiq", av.etiquette || "Avant"));
      p.apres = el("div", "cx-couche cx-apres"); p.apEcran = el("div", "ecran"); p.apres.append(p.apEcran, el("span", "cx-etiq", ap.etiquette || "Après"));
      p.trait = el("div", "cx-trait");
      p.cadre.append(p.avant, p.apres, p.trait);
      p.demo = el("div", "demo r d5", d.mention != null ? d.mention : MARQUE.mention);
      p.demo.style.left = "820px"; p.demo.style.top = "795px"; if (!p.demo.textContent) p.demo.style.display = "none";
      s.append(p.chiffreWrap, p.legendeWrap, p.cadre, p.demo);
    } else if (type === "libre") {
      // Diapo sur mesure : HTML libre (classes .r/.dN pour les révélations). Étapes : data-etape="k" visible à partir de l'étape k.
      if (d.titre) { p.titre = el("h2", "titre r d1", d.titre); s.append(p.titre); }
      p.libre = el("div", "libre", d.html || ""); s.append(p.libre);
    } else {
      const t = el("div", "texte");
      p.titre = el("h2", "titre r d1", d.titre || ""); t.append(p.titre);
      if (d.puce) { const [a, b] = d.puce.split(" · "); p.puce = el("div", "puce r d2", `<b>${a}</b>${b ? `<span>${b}</span>` : ""}`); t.append(p.puce); }
      p.chiffreWrap = el("div", "chiffre-wrap r d3");
      p.legendeWrap = el("div", "legende-wrap r d4");
      s.append(t, p.chiffreWrap, p.legendeWrap);
      if (etats[i].some((e) => e.fenetre)) {
        p.fenetre = el("div", "fenetre");
        p.fenEcran = el("div", "ecran");
        p.fenEcran.style.transform = `scale(${FEN.l / ECRAN.l})`;
        p.fenetre.append(p.fenEcran);
        s.append(p.fenetre);
      }
      if (etats[i].some((e) => e.telephone)) {
        p.telephone = el("div", "telephone");
        const ec = el("div", "ecran"); p.telEcran = el("div", "zoom"); ec.append(p.telEcran); p.telephone.append(ec);
        s.append(p.telephone);
      }
      p.demo = el("div", "demo r d5", d.mention != null ? d.mention : MARQUE.mention);
      if (!p.demo.textContent) p.demo.style.display = "none";
      s.append(p.demo);
      if (d.parcours && PARCOURS.length) {
        const pc = el("div", "parcours r d4");
        pc.style.gridTemplateColumns = `repeat(${PARCOURS.length}, 1fr)`;
        pc.append(el("div", "ligne"));
        p.curseur = el("div", "curseur"); pc.append(p.curseur);
        PARCOURS.forEach((n, k) => pc.append(el("span", d.parcours.includes(k) ? "actif" : "", n)));
        const colL = FEN.l / PARCOURS.length, a = Math.min(...d.parcours), b = Math.max(...d.parcours);
        p.curseur.style.left = `${a * colL + 6}px`;
        p.curseur.style.width = `${(b - a + 1) * colL - 12}px`;
        s.append(pc);
      }
    }
    scene.append(s);
    s._p = p; s._etape = -1;
    return s;
  });

  /* === ÉCRANS : un calque par écran, fondu enchaîné quand il change === */
  function montrer(conteneur, cap, cam, duree) {
    const actuel = conteneur.querySelector(".calque.courant");
    if (actuel && actuel.dataset.cap === cap) return actuel;
    let n;
    if (estHtml(cap)) {
      n = el("div", "calque ecran-html");
      n.innerHTML = sourceHtml(cap);
    } else {
      n = new Image(); n.className = "calque"; n.src = `captures/${cap}.png`; n.alt = ""; n.decoding = "sync";
    }
    n.dataset.cap = cap; n.classList.add("courant");
    conteneur.append(n);
    gsap.set(n, { x: cam.x, y: cam.y, scale: cam.s, opacity: duree ? 0 : 1 });
    if (actuel) {
      actuel.classList.remove("courant");
      if (duree) gsap.to(actuel, { opacity: 0, duration: duree, ease: "power1.inOut", onComplete: () => actuel.remove() });
      else actuel.remove();
    }
    if (duree) gsap.to(n, { opacity: 1, duration: duree, ease: "power1.inOut" });
    return n;
  }

  /* === CHIFFRE ET LÉGENDE === */
  function poserChiffre(wrap, c, anime, delai) {
    const ancien = wrap.querySelector(".chiffre");
    if (!c) { if (ancien) ancien.remove(); return; }
    if (ancien && ancien.dataset.v === JSON.stringify(c) && !anime) return;
    const span = el("span", "chiffre", texteChiffre(c)); span.dataset.v = JSON.stringify(c);
    wrap.append(span);
    if (ancien) {
      if (anime && ancien.isConnected) gsap.to(ancien, { opacity: 0, y: reduit() ? 0 : -16, duration: reduit() ? .18 : .3, ease: "power2.in", onComplete: () => ancien.remove() });
      else ancien.remove();
    }
    if (!anime) return;
    if (ancien) gsap.fromTo(span, { opacity: 0, y: reduit() ? 0 : 26 }, { opacity: 1, y: 0, duration: .6, delay: .12, ease: "power3.out" });
    if (c.texte == null && c.valeur > 0 && !reduit()) {
      const o = { v: 0 }; span.textContent = texteChiffre(c, 0);
      gsap.to(o, { v: c.valeur, duration: 1.1, delay: delai, ease: "power2.out", onUpdate: () => { span.textContent = texteChiffre(c, o.v); } });
    }
  }
  function poserLegende(wrap, texte, anime) {
    const ancien = wrap.querySelector(".legende");
    if (!texte) { if (ancien) ancien.remove(); return; }
    if (ancien && ancien.innerHTML === texte) return;
    const pp = el("p", "legende", texte); wrap.append(pp);
    if (ancien) {
      if (anime) { gsap.to(ancien, { opacity: 0, duration: .2, onComplete: () => ancien.remove() }); gsap.fromTo(pp, { opacity: 0 }, { opacity: 1, duration: .45, delay: .18, ease: "power1.out" }); } // un fondu : le chiffre et l'écran portent le mouvement
      else ancien.remove();
    }
  }

  /* === APPLIQUER UNE ÉTAPE ===
     anime : on avance (entrée ou étape suivante) ; sinon état final sans détour. */
  function appliquer(i, k, anime) {
    const s = slides[i], d = DIAPOS[i], e = etats[i][k], p = s._p, R = reduit(), type = d.type || "produit";
    const entree = s._etape === -1;
    s._etape = k;
    s.dataset.etape = k;

    if (type === "accroche") {
      const marque = !!e.marque, ch = etats[i][0].chiffre;
      gsap.killTweensOf([p.groupe, p.marque]);
      if (anime && marque && !entree) {
        gsap.to(p.groupe, { opacity: 0, y: R ? 0 : -30, duration: .4, ease: "power2.in" });
        gsap.fromTo(p.marque, { opacity: 0, y: R ? 0 : 30 }, { opacity: 1, y: 0, duration: .8, delay: .25, ease: "power3.out" });
      } else {
        gsap.set(p.groupe, { opacity: marque ? 0 : 1, y: 0 });
        gsap.set(p.marque, { opacity: marque ? 1 : 0, y: 0 });
      }
      if (!ch) return;
      if (anime && !marque && !R && ch.texte == null) {
        const o = { v: 0 }, pas = ch.arrondi || 1;
        p.chiffre.textContent = texteChiffre(ch, 0);
        gsap.to(o, { v: ch.valeur, duration: 1.4, delay: 1.5, ease: "power3.out", onUpdate: () => { p.chiffre.textContent = texteChiffre(ch, Math.round(o.v / pas) * pas); } });
      } else p.chiffre.textContent = texteChiffre(ch);
      return;
    }
    if (type === "chiffres") {
      p.colonnes.forEach(({ ch, c, n }) => {
        if (anime && !R && c.chiffre.texte == null && c.chiffre.valeur > 0) {
          const o = { v: 0 }; ch.textContent = texteChiffre(c.chiffre, 0);
          gsap.to(o, { v: c.chiffre.valeur, duration: 1.1, delay: .4 + n * .09, ease: "power2.out", onUpdate: () => { ch.textContent = texteChiffre(c.chiffre, o.v); } });
        } else ch.textContent = texteChiffre(c.chiffre);
      });
      return;
    }
    if (type === "fin") return;
    if (type === "revelation") {
      const n = etats[i].length, phase = n > 1 && k === n - 1 ? 2 : (k === 0 ? 0 : 1);
      const ind = (etats[i].find((x) => x.indice) || {}).indice || {}, cap = d.cap || ind.cap;
      if (!cap) return;
      const ecr = montrer(p.rvEcran, cap, { x: 0, y: 0, s: 1 }, 0);
      const camI = camera(cap, ECRAN.l, ECRAN.h, { ancre: ind.ancre, y: ind.y, zoom: ind.zoom || 2.2 }, ecr);
      const camF = camera(cap, ECRAN.l, ECRAN.h, (etats[i][n - 1].final) || { y: 0, zoom: 1 }, ecr);
      const v = POSE.revelation, plein = { x: 0, y: (1080 - 625 * 1.92) / 2, scale: 1.92 };
      gsap.killTweensOf([p.ligne, p.cadre, ecr, p.nom, p.rvLegende]);
      const poserEtat = (ph) => {
        gsap.set(p.ligne, { opacity: ph === 0 ? 1 : 0, y: 0 });
        gsap.set(p.cadre, ph === 0 ? { opacity: 0 } : ph === 1 ? { opacity: 1, x: plein.x, y: plein.y, scale: plein.scale, clipPath: "inset(0% 0% 0% 0% round 0px)" } : { opacity: 1, x: v.x, y: v.y, scale: v.s, clipPath: "inset(0% 0% 0% 0% round 0px)" });
        const c = ph === 2 ? camF : camI; gsap.set(ecr, { x: c.x, y: c.y, scale: c.s });
        gsap.set([p.nom, p.rvLegende], { opacity: ph === 2 ? 1 : 0, y: 0 });
      };
      if (!anime || R) { poserEtat(phase); return; }
      if (phase === 0) { poserEtat(0); if (entree) gsap.from(p.ligne, { opacity: 0, y: 20, duration: .5, delay: .15, ease: "power3.out" }); return; }
      if (phase === 1) {
        gsap.to(p.ligne, { opacity: 0, duration: .3, ease: "power1.in" });
        gsap.set(p.cadre, { opacity: 1, x: plein.x, y: plein.y, scale: plein.scale });
        gsap.set(ecr, { x: camI.x, y: camI.y, scale: camI.s });
        gsap.fromTo(p.cadre, { clipPath: "inset(46% 46% 46% 46% round 28px)" }, { clipPath: "inset(0% 0% 0% 0% round 0px)", duration: .9, delay: .2, ease: "power3.inOut" });
        gsap.set([p.nom, p.rvLegende], { opacity: 0 });
        return;
      }
      // phase 2 : la caméra recule sur 1,2 s, l'écran se pose à sa place, puis la phrase héros, puis rien ne bouge.
      gsap.set(p.ligne, { opacity: 0 });
      if (k === 0 || gsap.getProperty(p.cadre, "opacity") < .5) gsap.set(p.cadre, { opacity: 1, x: plein.x, y: plein.y, scale: plein.scale, clipPath: "inset(0% 0% 0% 0% round 0px)" });
      gsap.to(p.cadre, { x: v.x, y: v.y, scale: v.s, duration: 1.2, ease: "power3.inOut" });
      gsap.to(ecr, { x: camF.x, y: camF.y, scale: camF.s, duration: 1.2, ease: "power3.inOut" });
      gsap.fromTo(p.nom, { opacity: 0, y: 20 }, { opacity: 1, y: 0, duration: .6, delay: 1.05, ease: "power3.out" });
      gsap.fromTo(p.rvLegende, { opacity: 0, y: 20 }, { opacity: 1, y: 0, duration: .5, delay: 1.25, ease: "power3.out" });
      return;
    }
    if (type === "contraste") {
      const av = etats[i][0].avant || {}, ap = (etats[i].find((x) => x.apres) || {}).apres || {};
      const poserCouche = (cont, c) => { if (!c.cap) return; const nn = montrer(cont, c.cap, { x: 0, y: 0, s: 1 }, 0); const cm = camera(c.cap, ECRAN.l, ECRAN.h, c.ancre || c.zoom || c.y != null ? c : null, nn); gsap.set(nn, { x: cm.x, y: cm.y, scale: cm.s }); };
      poserCouche(p.avEcran, av); poserCouche(p.apEcran, ap);
      const apres = !!e.apres, cote = apres ? ap : av;
      poserChiffre(p.chiffreWrap, cote.chiffre, anime, entree ? .5 : .35);
      poserLegende(p.legendeWrap, cote.legende, anime);
      gsap.killTweensOf([p.apres, p.trait]);
      if (anime && apres && !entree && !R) {
        gsap.fromTo(p.apres, { clipPath: "inset(0% 100% 0% 0%)" }, { clipPath: "inset(0% 0% 0% 0%)", duration: .9, ease: "power3.inOut" });
        gsap.fromTo(p.trait, { x: 0, opacity: 1 }, { x: 1000, duration: .9, ease: "power3.inOut", onComplete: () => gsap.to(p.trait, { opacity: 0, duration: .25 }) });
      } else { gsap.set(p.apres, { clipPath: apres ? "inset(0% 0% 0% 0%)" : "inset(0% 100% 0% 0%)" }); gsap.set(p.trait, { opacity: 0 }); }
      return;
    }
    if (type === "libre") {
      // Les éléments [data-etape] apparaissent à leur étape ; la diapo peut aussi styler .slide[data-etape="k"].
      p.libre.querySelectorAll("[data-etape]").forEach((n) => {
        const vis = k >= +n.dataset.etape;
        gsap.killTweensOf(n);
        if (anime && vis && +n.dataset.etape === k && !entree && !R) gsap.fromTo(n, { opacity: 0, y: 20 }, { opacity: 1, y: 0, duration: .5, ease: "power3.out" });
        else gsap.set(n, { opacity: vis ? 1 : 0, y: 0 });
      });
      if (typeof d.etape === "function") d.etape({ diapo: s, etape: k, anime, reduit: R, gsap });
      return;
    }

    // --- Diapo produit ---
    poserChiffre(p.chiffreWrap, e.chiffre, anime, entree ? .6 : .15);
    poserLegende(p.legendeWrap, e.legende, anime);
    const dispo = e.disposition || "normal";

    if (p.fenetre) {
      if (e.fenetre) {
        const v = POSE.fenetre[dispo] || POSE.fenetre.normal;
        // L'écran est posé d'abord (caméra neutre) pour que les ancres HTML soient mesurables.
        const n = montrer(p.fenEcran, e.fenetre.cap, { x: 0, y: 0, s: 1 }, anime && !entree ? .45 : 0);
        const cam0 = camera(e.fenetre.cap, ECRAN.l, ECRAN.h, e.fenetre, n);
        const camFin = e.fenetre.glisse ? camera(e.fenetre.cap, ECRAN.l, ECRAN.h, e.fenetre.glisse, n) : cam0;
        gsap.killTweensOf(n, "x,y,scale");
        if (anime && e.fenetre.glisse && !R) {
          gsap.set(n, { x: cam0.x, y: cam0.y, scale: cam0.s });
          gsap.to(n, { x: camFin.x, y: camFin.y, scale: camFin.s, duration: 1.6, delay: entree ? 1.4 : 1, ease: "power2.inOut" });
        } else if (anime && e.fenetre.glisse) {
          gsap.set(n, { x: cam0.x, y: cam0.y, scale: cam0.s });
          plusTard(() => gsap.to(n, { opacity: 0, duration: .15, yoyo: true, repeat: 1, onRepeat: () => gsap.set(n, { x: camFin.x, y: camFin.y, scale: camFin.s }) }), 1400);
        } else gsap.set(n, { x: anime ? cam0.x : camFin.x, y: anime ? cam0.y : camFin.y, scale: anime ? cam0.s : camFin.s });
        gsap.killTweensOf(p.fenetre);
        if (anime && entree) {
          gsap.set(p.fenetre, { x: v.x, y: v.y, scale: v.s, opacity: 1 });
          if (!R && !herite.fenetre) gsap.from(p.fenetre, { y: v.y + 24, opacity: 0, duration: .8, delay: .35, ease: "power3.out" });
        } else if (anime) gsap.to(p.fenetre, { x: v.x, y: v.y, scale: v.s, opacity: 1, duration: R ? .2 : .7, ease: "power3.inOut" });
        else gsap.set(p.fenetre, { x: v.x, y: v.y, scale: v.s, opacity: 1 });
      } else gsap.set(p.fenetre, { opacity: 0 });
    }

    if (p.telephone) {
      if (e.telephone) {
        const v = POSE.telephone[p.fenetre && e.fenetre ? "duo" : "seul"];
        const visible = !entree && gsap.getProperty(p.telephone, "opacity") > .5;
        montrer(p.telEcran, e.telephone.cap, { x: 0, y: 0, s: 1 }, 0);
        gsap.killTweensOf(p.telephone);
        if (anime && !visible) {
          gsap.set(p.telephone, { x: v.x, y: v.y, scale: v.s, opacity: 1 });
          if (!R && !(entree && herite.telephone)) gsap.from(p.telephone, { x: v.x + 40, opacity: 0, duration: .8, delay: entree ? .4 : .1, ease: "power3.out" });
        } else gsap.set(p.telephone, { x: v.x, y: v.y, scale: v.s, opacity: 1 });
        if (e.telephone.suite) {
          const suite = e.telephone.suite;
          if (anime) plusTard(() => { if (s._etape === k && slides[courante] === s) montrer(p.telEcran, suite.cap, { x: 0, y: 0, s: 1 }, R ? .2 : .5); }, suite.delai * 1000);
          else montrer(p.telEcran, suite.cap, { x: 0, y: 0, s: 1 }, 0);
        }
      } else gsap.set(p.telephone, { opacity: 0 });
    }

    // La mention de démonstration suit l'objet principal.
    const fp = POSE.fenetre[dispo] || POSE.fenetre.normal;
    const sous = e.fenetre && !(e.telephone && dispo === "duo") ? { x: fp.x, y: fp.y + FEN.h * fp.s + 20 } : null;
    if (!p.demo.textContent) return;
    if (sous) { p.demo.style.left = `${sous.x}px`; p.demo.style.top = `${sous.y}px`; p.demo.style.display = d.parcours ? "none" : ""; }
    else if (e.telephone) { p.demo.style.display = ""; p.demo.style.left = "200px"; p.demo.style.top = "980px"; }
    else p.demo.style.display = "none";
  }

  /* === LIGNE DE PROGRESSION === */
  const ligne = document.getElementById("progression");
  const trace = ligne && ligne.querySelector(".trace"), point = ligne && ligne.querySelector(".point"), train = ligne && ligne.querySelector(".train");
  const HAUT = 22, BAS = 964;
  let ligneY = HAUT;
  function rejouer(e, c) { e.classList.remove(c); void e.offsetWidth; e.classList.add(c); }
  function avancerLigne(i, premiere) {
    if (!ligne) return;
    const fin = i === slides.length - 1, y = HAUT + (BAS - HAUT) * (i / Math.max(1, slides.length - 1));
    ligne.style.setProperty("--pd", fin ? "1.15s" : ".85s");
    train.style.top = Math.min(y, ligneY) + "px"; train.style.height = Math.abs(y - ligneY) + "px";
    ligne.classList.toggle("monte", y < ligneY);
    ligne.classList.toggle("fin", fin);
    if (!premiere) rejouer(ligne, "va");
    trace.style.transform = `scaleY(${y / 1080})`;
    point.style.transform = `translateY(${y}px)`;
    ligneY = y;
  }

  /* === FIL PERSISTANT (option, façon ticket PapAI) : #fil dans index.html, état lu dans DIAPOS[i].etat ===
     <div class="fil" id="fil"><span class="fil-id">Demande #0412</span><span class="fil-etat"><i></i><b></b></span><div class="fil-piste"><div></div></div></div> */
  const fil = document.getElementById("fil");
  function avancerFil(i) {
    if (!fil) return;
    let etat = null;
    for (let n = i; n >= 0 && etat == null; n--) etat = DIAPOS[n].etat;
    const b = fil.querySelector(".fil-etat b"), pastille = fil.querySelector(".fil-etat");
    if (b && etat != null && b.textContent !== etat) { b.textContent = etat; if (!reduit()) rejouer(pastille, "pop"); }
    fil.classList.toggle("fini", i === slides.length - 1);
    fil.classList.toggle("cache", !!DIAPOS[i].sansFil);
    const piste = fil.querySelector(".fil-piste > div");
    if (piste) piste.style.transform = `scaleX(${i / Math.max(1, slides.length - 1)})`;
  }

  /* === PROMPTEUR (option ?prompteur) : texte parlé en bas de l'écran, pour répéter ou lire sur l'écran de l'orateur. N le masque. === */
  const PROMPTEUR = params.has("prompteur") && !APERCU;
  let panneau = null;
  if (PROMPTEUR) {
    panneau = el("div", "prompteur");
    document.body.append(panneau);
    document.documentElement.classList.add("avec-prompteur");
  }
  function majPrompteur() {
    if (!panneau) return;
    const d = DIAPOS[courante], k = slides[courante]._etape, suite = DIAPOS[courante + 1];
    const mot = ((d.etapes || [])[k] || {}).mot;
    let notes = (d.notes || "");
    if (mot) { const rx = new RegExp(mot.replace(/[.*+?^${}()|[\]\\]/g, "\\$&"), "i"); notes = notes.replace(rx, (m) => `<mark>${m}</mark>`); }
    notes = notes.replace(/→/g, '<span class="fleche">→</span>').replace(/\[pause\]/g, '<span class="pause">[pause]</span>');
    panneau.innerHTML = `<div class="tete">Diapo ${courante + 1} / ${slides.length}${nbEtapes(courante) > 1 ? ` · étape ${k + 1} / ${nbEtapes(courante)}` : ""}${d.fin ? ` · fin visée ${d.fin}` : ""} · N masque</div><div class="texte-dit">${notes}</div>${suite && suite.notes ? `<div class="ensuite">Ensuite : ${suite.notes.replace(/→|\[pause\]/g, "").slice(0, 90).replace(/[\s.,;:]+$/, "")}…</div>` : ""}`;
  }

  /* === CHANGEMENT DE DIAPO : 0 Magic Move, 1 Coupe (touche T) === */
  const NOMS = ["Magic Move", "Coupe"];
  let T = [0, 1].includes(parseInt(params.get("t"), 10)) ? parseInt(params.get("t"), 10) : 0;
  const variante = document.querySelector(".variante");
  function choisirT(t, montrerNom) {
    T = t; scene.dataset.t = T;
    if (variante) { variante.textContent = `T · ${NOMS[T]}`; if (montrerNom) { variante.classList.add("on"); clearTimeout(choisirT.k); choisirT.k = setTimeout(() => variante.classList.remove("on"), 900); } }
  }
  let courante = -1, vt = null, enCours = [], debut = null;
  const anim = (e, kf, o) => { const a = e.animate(kf, o); enCours.push(a); return a; };
  function coupe(prev, next, retour) {
    const dir = retour ? -1 : 1;
    prev.classList.add("sortante");
    [...prev.children].forEach((l) => anim(l, [{ opacity: 1, transform: "none" }, { opacity: 0, transform: `translateY(${-dir * 24}px)` }], { duration: 170, easing: "cubic-bezier(.55,0,1,.45)", fill: "both", composite: "add" }));
    anim(next, [{ opacity: 0 }, { opacity: 1 }], { duration: 130, delay: 90, easing: "linear", fill: "backwards" });
    setTimeout(() => prev.classList.remove("sortante"), 260);
  }
  const NOMS_VT = [[".titre", "vt-titre"], [".chiffre-wrap", "vt-chiffre"], [".fenetre", "vt-ecran"], [".telephone", "vt-tel"]];
  function mesurerVT(sl) {
    const o = {}; if (!sl) return o;
    const sc = scene.getBoundingClientRect(), z = sc.width / 1920;
    const pos = (e) => { const r = e.getBoundingClientRect(); return r.width ? { x: (r.left - sc.left) / z, y: (r.top - sc.top) / z } : null; };
    NOMS_VT.forEach(([q, n]) => { const e = sl.querySelector(q); const r = e && pos(e); if (r) o[n] = r; });
    sl.querySelectorAll("[data-vt]").forEach((e) => { const r = pos(e); if (r) o[e.dataset.vt] = r; });
    return o;
  }
  function arreter() {
    enCours.forEach((a) => a.cancel()); enCours = [];
    minuteurs.forEach(clearTimeout); minuteurs = [];
    if (vt) { try { vt.skipTransition(); } catch (e) { /* rien */ } vt = null; }
  }

  function aller(i, k = 0, anime = true) {
    i = clamp(i, 0, slides.length - 1);
    k = clamp(k, 0, nbEtapes(i) - 1);
    if (i === courante) { appliquer(i, k, anime); notifier(); return; }
    const prev = slides[courante], next = slides[i], premiere = courante < 0, retour = !premiere && i < courante;
    const mouvement = anime && !premiere && !reduit();
    arreter();
    const vu = (sl, cle) => sl && sl._p[cle] && gsap.getProperty(sl._p[cle], "opacity") > .5;
    herite = mouvement && T === 0 && document.startViewTransition ? { fenetre: vu(prev, "fenetre"), telephone: vu(prev, "telephone") } : {};
    courante = i;
    const rendre = () => {
      scene.classList.toggle("retour", retour);
      slides.forEach((s) => s.classList.remove("active"));
      slides.forEach((s, n) => { if (n !== i) s._etape = -1; });
      next._etape = -1;
      gsap.killTweensOf(next.querySelectorAll("*"));
      void scene.offsetWidth;
      next.classList.add("active");
      appliquer(i, k, anime && !retour);
      avancerLigne(i, premiere);
      avancerFil(i);
      notifier();
    };
    if (mouvement && T === 0 && document.startViewTransition && !document.hidden) {
      // Magic Move : la durée suit la distance parcourue (< 30 % de la largeur : 600 ms ; < 70 % : 800 ; au-delà : 1000).
      const avant = mesurerVT(prev);
      const v = (vt = document.startViewTransition(rendre));
      v.ready.then(() => {
        const apres = mesurerVT(next);
        for (const a of document.getAnimations()) {
          const m = /^::view-transition-group\((.+)\)$/.exec((a.effect && a.effect.pseudoElement) || "");
          if (!m || !avant[m[1]] || !apres[m[1]]) continue;
          const dist = Math.hypot(apres[m[1]].x - avant[m[1]].x, apres[m[1]].y - avant[m[1]].y) / 1920;
          a.effect.updateTiming({ duration: dist < .3 ? 600 : dist < .7 ? 800 : 1000 });
        }
      }).catch(() => {});
      v.updateCallbackDone.catch(() => {});
      v.finished.catch(() => {}).then(() => { if (vt === v) vt = null; });
    } else {
      rendre();
      if (mouvement && T === 1 && prev) coupe(prev, next, retour);
    }
    if (i > 0 && debut === null && !STATIQUE) debut = Date.now();
  }
  const suivant = () => {
    const k = slides[courante]._etape;
    if (k < nbEtapes(courante) - 1) aller(courante, k + 1, true);
    else if (courante < slides.length - 1) aller(courante + 1, 0, true);
  };
  const precedent = () => {
    const k = slides[courante]._etape;
    if (k > 0) aller(courante, k - 1, false);
    else if (courante > 0) aller(courante - 1, nbEtapes(courante - 1) - 1, false);
  };

  /* === ÉCHELLE 16:9 === */
  function ajuster() {
    const sc = Math.min(innerWidth / 1920, innerHeight / 1080);
    scene.style.transform = `translate(${(innerWidth - 1920 * sc) / 2}px, ${(innerHeight - 1080 * sc) / 2}px) scale(${sc})`;
  }
  addEventListener("resize", ajuster); ajuster();

  /* === ADRESSE, COMPTEUR, PRÉSENTATEUR === */
  let presentateur = null;
  const compte = document.querySelector(".compte");
  function notifier() {
    const k = slides[courante]._etape;
    const h = `#${courante + 1}${k > 0 ? "." + (k + 1) : ""}`;
    if (!APERCU && location.hash !== h) { try { history.replaceState(null, "", location.pathname + location.search + h); } catch (e) { /* rien */ } }
    if (compte) compte.textContent = `${courante + 1} / ${slides.length}`;
    majPrompteur();
    if (presentateur && !presentateur.closed) presentateur.postMessage({ type: "deck-etat", diapo: courante, etape: k, debut }, "*");
  }
  const lireAdresse = () => { const m = location.hash.match(/^#(\d+)(?:\.(\d+))?/); return m ? [parseInt(m[1], 10) - 1, m[2] ? parseInt(m[2], 10) - 1 : 0] : [0, 0]; };
  addEventListener("message", (ev) => {
    const m = ev.data || {};
    if (m.type !== "deck-cmd") return;
    if (m.action === "bonjour") { presentateur = ev.source; notifier(); }
    else if (m.action === "suivant") suivant();
    else if (m.action === "precedent") precedent();
    else if (m.action === "aller") aller(m.diapo, m.etape || 0, false);
    else if (m.action === "chrono") { debut = m.valeur; notifier(); }
  });

  /* === ENTRÉES === */
  if (!APERCU) {
    addEventListener("keydown", (e) => {
      if (e.metaKey || e.ctrlKey || e.altKey) return;
      const t = e.key;
      if (["ArrowRight", "ArrowDown", "PageDown", " ", "Enter"].includes(t)) { e.preventDefault(); suivant(); }
      else if (["ArrowLeft", "ArrowUp", "PageUp", "Backspace"].includes(t)) { e.preventDefault(); precedent(); }
      else if (t === "Home") aller(0, 0, false);
      else if (t === "End") aller(slides.length - 1, 0, false);
      else if (t === "t" || t === "T") choisirT((T + 1) % NOMS.length, true);
      else if (t === "f" || t === "F") { document.fullscreenElement ? document.exitFullscreen() : document.documentElement.requestFullscreen().catch(() => {}); }
      else if (t === "p" || t === "P") { presentateur = window.open("presentateur.html", "deck-presentateur", "width=1280,height=800"); setTimeout(notifier, 700); }
      else if (t === "r" || t === "R") { debut = Date.now(); notifier(); }
      else if ((t === "n" || t === "N") && panneau) panneau.classList.toggle("cache");
    });
    viewport.addEventListener("click", (e) => (e.clientX < innerWidth / 3 ? precedent : suivant)());
    let x0 = null;
    viewport.addEventListener("touchstart", (e) => { x0 = e.touches[0].clientX; }, { passive: true });
    viewport.addEventListener("touchend", (e) => { if (x0 === null) return; const dx = e.changedTouches[0].clientX - x0; if (Math.abs(dx) > 40) (dx < 0 ? suivant : precedent)(); x0 = null; });
    setTimeout(() => { const ind = document.querySelector(".indice"); if (ind) ind.style.opacity = 0; }, 4000);
  }
  addEventListener("hashchange", () => { const [i, k] = lireAdresse(); if (i !== courante || k !== slides[courante]._etape) aller(i, k, false); });

  /* === IMPRESSION : chaque diapo dans son état final === */
  addEventListener("beforeprint", () => { arreter(); slides.forEach((s, i) => { s._etape = -1; appliquer(i, nbEtapes(i) - 1, false); }); });
  addEventListener("afterprint", () => { slides.forEach((s, i) => { s._etape = -1; if (i !== courante) appliquer(i, 0, false); }); appliquer(courante, nbEtapes(courante) - 1, false); });

  /* === PRÉCHAUFFAGE : chaque diapo est peinte une fois pendant l'accroche (images décodées avant leur entrée) === */
  function prechauffer() {
    slides.forEach((s, i) => { if (i !== courante) { appliquer(i, 0, false); s._etape = -1; } });
    let n = 0;
    const chauffe = () => {
      if (n >= slides.length) return;
      const sl = slides[n++];
      if (sl.classList.contains("active") || vt || enCours.length) { setTimeout(chauffe, 140); return; }
      sl.classList.add("chaude");
      requestAnimationFrame(() => requestAnimationFrame(() => { sl.classList.remove("chaude"); setTimeout(chauffe, 100); }));
    };
    chauffe();
  }

  /* === DÉMARRAGE === */
  choisirT(T);
  const demarrer = () => {
    const [i, k] = lireAdresse();
    // ?from=N ouvre la diapo N sans mouvement puis joue la transition vers #M ; ?freeze=ms fige tout à cet instant.
    const de = parseInt(params.get("from"), 10), fige = parseInt(params.get("freeze"), 10);
    const figer = () => { if (Number.isFinite(fige)) setTimeout(() => { document.getAnimations().forEach((a) => { a.pause(); a.currentTime = fige; }); gsap.globalTimeline.pause(); gsap.globalTimeline.time(gsap.globalTimeline.time() + fige / 1000 - .03); }, 30); };
    if (Number.isFinite(de)) { aller(de - 1, 0, false); setTimeout(() => { aller(i, k, true); figer(); }, 80); }
    else { aller(i, k, !STATIQUE); figer(); }
    document.documentElement.dataset.pret = "1";
    if (!STATIQUE) setTimeout(prechauffer, 1200);
  };
  (document.fonts && document.fonts.ready ? document.fonts.ready : Promise.resolve()).then(demarrer);
  window.DECK = { aller, suivant, precedent, etapes: () => DIAPOS.map((d, i) => nbEtapes(i)) };
})();
