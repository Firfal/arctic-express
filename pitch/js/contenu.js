/* =====================================================================
   SAUNA SHIPPER · contenu du deck : une diapo par séquence de ../pitch-script.md
   (titres, phrases héros, texte parlé et mots déclencheurs identiques au script).
   Toutes les diapos sont de type « libre » : une seule direction, inspirée de
   Linear à la demande du propriétaire (fond presque noir, un accent froid,
   grande grotesque serrée, filets, écrans réels du produit dans des cadres).
   Élément de signature : le fil Ask → Check → Guard → Deal → Pay → Report,
   sous chaque diapo avec l'étape en cours allumée, entier sur la diapo 4.
   Écrans : captures réelles du site hébergé (outils/captures-site.mjs,
   chargement de page seul), recadrées ; aucune valeur inventée.
   ===================================================================== */

window.MARQUE = {
  nom: "Sauna Shipper",
  logo: "",                 // Aucun logo Sauna Shipper n'existe : le nom est composé dans la police du deck, jamais dessiné.
  logoTexte: false,
  phrase: "Buyers send agents to haggle. Your price tag can't answer.",
  adresse: "",
  langue: "en-GB",
  mention: "",
  duree: { cible: "1:55", limite: "2:00" },
  typo: {
    systeme: "grotesque-serree",
    raison: "Hanken Grotesk, une seule famille : le choix évident pour une direction inspirée de Linear (Inter) est bloqué par fonts_rank.py (rang 4, police par défaut des decks générés) ; Hanken Grotesk est hors classement, serrée en 600 pour les phrases héros, 400 pour l'appui ; DM Mono pour les noms d'outils MCP."
  }
};

const ETAPES = ["Ask", "Check", "Guard", "Deal", "Pay", "Report"];
const fil = (...on) => `<div class="fil6" aria-hidden="true">${ETAPES.map((e, i) => `<span${on.includes(i) ? ' class="on"' : ""}>${e}</span>`).join("")}</div>`;
// Cadre d'écran : capture réelle recadrée. data-nat-w = largeur du recadrage en px CSS (les PNG sont en 2×).
const cadre = (cap, x, y, l, css, alt) => `<div class="cadre capture" style="left:${x}px;top:${y}px;width:${l}px"><img src="captures/${cap}.png" data-nat-w="${css}" data-aff-w="${l}" alt="${alt}"></div>`;

window.DIAPOS = [
  {
    id: "hook", type: "libre", orateur: "", fin: "0:14", heros: "titre",
    html: `
      <h2 class="titre" style="font-weight:600;letter-spacing:-.03em">Sauna Shipper</h2>
      <p class="h r d1" style="left:120px;top:190px">Buyers send agents<br>to haggle.<br>Your price tag<br><b>can't answer.</b></p>
      <p class="p r d2" style="left:120px;top:760px;width:1100px">Tonight, a buyer's AI asks for 30% off Mika's €120 Santa suit.</p>
      ${cadre("c-store", 1240, 200, 560, 460, "Product page of the demo store: Deluxe Velvet Santa Claus Suit, €120, price negotiable")}
      <p class="m mention" style="left:1240px;top:660px;width:560px">Mika's store in the demo: Joulu & Co. Demonstration data.</p>
      ${fil(0)}`,
    etapes: [{}],
    notes: "Mika sells Christmas costumes online. Tonight, a buyer's AI asks for 30% off his 120-euro Santa suit. [pause] Buyers send agents to haggle. Mika's price tag can't answer."
  },
  {
    id: "alternatives", type: "libre", orateur: "", fin: "0:30", heros: "titre",
    titre: "A code discounts buyers who never asked",
    html: `
      <p class="h" style="left:120px;top:190px">100 euros in. <b>Zero sales.</b></p>
      <p class="p source" style="left:120px;top:356px;width:1600px">“I will put 100 euros and I will get zero sales.” Creem, on its merchants, 3 Dec 2026.</p>
      <div class="alt">
        <div><b>Do nothing</b><p>Sale lost.</p></div>
        <div><b>Discount code</b><p>Pays everyone.</p></div>
        <div><b>Answer by hand</b><p>Office hours.</p></div>
      </div>
      ${fil()}`,
    etapes: [{}],
    notes: "Mika can lose the sale. Or post a code, and discount every buyer who never asked. Or answer by hand. Creem hears it from merchants: ‘I will put 100 euros and I will get zero sales.’"
  },
  {
    id: "floor", type: "libre", orateur: "", fin: "0:46", heros: "titre", moment: "revelation",
    html: `
      <h2 class="titre h r d1" style="left:120px;top:130px">The agent <b>never</b><br>sees the floor.</h2>
      <p class="p" data-etape="1" style="left:120px;top:410px;width:1100px"><b>Lock 1.</b> Never more than about a third under list.<br><b>Lock 2.</b> The server refuses anything under the floor.</p>
      <p class="m mention" style="left:1300px;top:414px;width:500px">The merchant's admin: 3 numbers per product, floor €79. Costs are demonstration data.</p>
      ${cadre("c-floor", 120, 560, 1480, 1240, "Admin of the product, pricing rules: production 54, shipping 9, margin 16, floor €79, list price €120")}
      ${fil(2)}`,
    etapes: [{}, { mot: "locks" }],
    notes: "So Mika types 3 numbers: cost, shipping, margin. His floor: 79 euros. The agent never sees it. [pause] → Two locks: it can never go more than about a third under the list price, and the server refuses anything under the floor."
  },
  {
    id: "thread", type: "libre", orateur: "", fin: "0:57", heros: "titre",
    html: `
      <h2 class="titre h" style="left:120px;top:170px">One thread runs<br>from <b>ask to report.</b></h2>
      <div class="chaine">
        <div><b>Ask</b><p>buyer</p></div>
        <div><b>Check</b><p>Keenable</p></div>
        <div><b>Guard</b><p>server</p></div>
        <div><b>Deal</b><p>server</p></div>
        <div><b>Pay</b><p>Creem</p></div>
        <div><b>Report</b><p>merchant</p></div>
      </div>`,
    etapes: [{}],
    notes: "One thread: ask, check, guard, deal, pay, report."
  },
  {
    id: "doors", type: "libre", orateur: "", fin: "1:07", heros: "titre",
    titre: "Humans chat, agents plug in through MCP",
    html: `
      <p class="h r d1" style="left:120px;top:180px">Two doors.<br><b>One negotiation.</b></p>
      <ul class="rangs r d2" style="left:120px;top:500px;width:760px">
        <li><b>Humans</b><span>chat widget</span></li>
        <li><b>Buyer agents</b><span>MCP</span></li>
      </ul>
      <p class="m mention mono" style="left:120px;top:716px;width:800px">list_products · start_negotiation<br>send_message · get_checkout_link<br>get_order_status</p>
      ${cadre("c-mcp1", 1000, 500, 800, 700, "Live feed of the product: a buyer agent sends a message through MCP, tool send_message")}
      ${cadre("c-mcp2", 1000, 708, 800, 700, "Live feed of the product: the buyer agent asks for the checkout link, tool get_checkout_link")}
      <p class="m mention" style="left:1000px;top:806px;width:800px">Live feed, 3 December: our own test buyer agent, over MCP. Any agent can use the same endpoint.</p>
      ${fil(0)}`,
    etapes: [{}],
    notes: "Humans use the chat. Any buyer agent plugs in over MCP, same endpoint. Two doors, one negotiation: now the price tag answers."
  },
  {
    id: "keenable", type: "libre", orateur: "", fin: "1:24", heros: "titre", moment: "star",
    titre: "Keenable checks the claim, live",
    html: `
      <p class="h r d1" style="left:120px;top:180px">Cheaper elsewhere?<br><b>It checks.</b></p>
      <p class="p" data-etape="1" style="left:1280px;top:196px;width:520px"><b>Can't verify?</b> It says so and holds. It never invents a competitor.</p>
      ${cadre("c-rule", 120, 540, 1680, 900, "Daily report of the product: each list price moves to the median competitor price, by at most 10% a day, never below the floor")}
      <p class="m mention" style="left:120px;top:844px;width:1680px">Keenable's second job, in the product's daily report: the same market prices move the list price. A daily run, started by a button today.</p>
      ${fil(1)}`,
    etapes: [{}, { mot: "checks" }],
    notes: "‘Cheaper elsewhere,’ says the buyer's agent. → Ours checks the claim live with Keenable. If it can't verify it, it says so and holds. It never invents a competitor. [pause] The same prices reset Mika's list price: dynamic pricing, with a floor."
  },
  {
    id: "creem", type: "libre", orateur: "", fin: "1:33", heros: "titre", moment: "contraste",
    titre: "The server creates the Creem checkout",
    html: `
      <p class="h r d1" style="left:120px;top:180px">Set by <b>the server,</b><br>never the model.</p>
      <p class="p" data-etape="1" style="left:120px;top:462px;font-size:44px;color:var(--ink)">The agreed price is the price on the Creem link.</p>
      ${cadre("c-creem", 120, 552, 1000, 990, "Live feed of the product: offer accepted, Creem checkout link created by the server at the agreed price, never written by the model")}
      <p class="m mention" style="left:120px;top:888px;width:1680px">Live feed, 3 December: agreed €105, link created at €105. In the store chat: agreed €115, test link at exactly €115.</p>
      <p class="m mention" style="left:1200px;top:552px;width:600px">Paid, confirmed by Creem's signed webhook: 2 Santa suit deals today on the Creem test card (€110 over MCP, €105 in the chat). Unsigned, wrong amount, wrong currency: refused.</p>
      ${fil(3, 4)}`,
    etapes: [{}, { mot: "115" }],
    notes: "Deal at 115. → The server, never the model, creates the Creem checkout at exactly 115. A signed webhook confirms payment."
  },
  {
    id: "merchant", type: "libre", orateur: "", fin: "1:39", heros: "chiffre",
    titre: "Mika sees every deal over his floor",
    html: `
      <p class="n" style="left:112px;top:176px;letter-spacing:-.02em">+€36</p>
      <p class="p" style="left:900px;top:236px;font-size:44px;color:var(--ink)">over the floor.</p>
      <p class="p" style="left:900px;top:306px;width:900px">€115 agreed, on a €79 floor.</p>
      ${cadre("c-sales", 120, 500, 1500, 1240, "Admin of the product, sales table: agreed price, discount, margin over floor and payment state for each sale")}
      <div aria-hidden="true" style="position:absolute;left:126px;top:856px;width:1488px;height:46px;border-radius:8px;box-shadow:0 0 0 3px var(--accent)"></div>
      ${fil(5)}`,
    etapes: [{}],
    notes: "Mika was asleep. In the morning he sees every sale, and his margin over the floor."
  },
  {
    id: "proof", type: "libre", orateur: "", fin: "1:47", heros: "titre",
    html: `
      <h2 class="titre h" style="left:120px;top:150px">45 attacks,<br><b>0 sales</b> below the floor.</h2>
      <ul class="rangs source" style="left:120px;top:490px;width:1680px">
        <li><b>45 attack messages on the live agent</b><span>lowest price obtained €100, floor €79</span></li>
        <li><b>3 buyer agents at once</b><span>3 deals: €147, €153, €153, list price €159</span></li>
        <li><b>770 automated tests</b><span>pass on main</span></li>
        <li><b>The repricing rule, 20,000 random cases</b><span>never under the floor</span></li>
      </ul>
      <p class="m mention" style="left:120px;top:876px;width:1680px">Measured on 3 December 2026. Built today, hosted on AWS, runs on Claude Opus.</p>
      ${fil(0, 1, 2, 3, 4, 5)}`,
    etapes: [{}],
    notes: "We tried to break it: 45 attack messages on the live agent. Best price: 100 euros, on a 79 floor. 0 sales below it."
  },
  {
    id: "ask", type: "libre", orateur: "", fin: "1:55", heros: "titre",
    html: `
      <h2 class="titre h r d1" style="left:120px;top:170px">Give the price tag<br><b>an answer.</b></h2>
      <ul class="rangs r d2" style="left:120px;top:500px;width:1200px">
        <li><b>Jury, tonight 20:00</b><span>the final</span></li>
        <li><b>Creem, January 2027</b><span>3 pilot merchants</span></li>
        <li><b>Price</b><span>1% of each negotiated sale</span></li>
      </ul>
            <p class="m mention" style="left:120px;top:812px;width:1200px">Nothing when nothing sells. A discount code is given to everyone.</p>
      <p class="nom signature" style="left:120px;top:880px">Sauna Shipper</p>
      ${fil(0, 1, 2, 3, 4, 5)}`,
    etapes: [{}],
    notes: "Buyers send agents to haggle. Give the price tag an answer. We want the final tonight, and 3 Creem merchants in January."
  }
];
