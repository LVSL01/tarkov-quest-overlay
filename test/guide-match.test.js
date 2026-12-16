// Vérifie l'association images du wiki -> objectifs sur des guides réels (texte relevé le 2026-12-16).
const assert = require('assert');
const { makeMatcher } = require('../src/renderer/guide-match.js');
const data = require('../data/snapshot-en.json');
const match = makeMatcher(data.maps);
const name = (id) => (data.items[id] || {}).name;
const task = (n) => data.tasks.find((t) => t.name === n);
const B = (texts, caps) => ({ text: texts.join(' '), last: texts[texts.length - 1], images: caps.map((c, i) => ({ src: 'img' + i + c, caption: c })) });
const where = (t, r) => Object.fromEntries(t.objectives.map((o, i) => [i, r.byObj.has(o.id) ? r.byObj.get(o.id).images.map((x) => x.caption).join(' | ') + ' [' + r.byObj.get(o.id).conf + ']' : '-']));

const cases = {
  'Viewer': [B(['In this quest you have to place 1 WI-FI Camera each on Woods, Shoreline and Factory.', 'On Woods it has to be placed at a rock ledge with a tree on the mountain.'], ['Location marked on map', 'Placement location surroundings', 'Placement location']),
    B(['On Shoreline it has to be placed at the top of the lighthouse near the pier.'], ['Lighthouse location marked on map', 'The lighthouse']),
    B(['On Factory it has to be placed at the top of the office area stairs that are on the "Gate 3" extraction side, on the wall next to a broken chair.'], ['Placement location'])],
  'Anesthesia': [B(['In this quest you have to mark Sanitar\'s 3 treatment locations ("trading posts") with MS2000 Marker on Shoreline.'], ['Locations marked on map', '1: Next to the ambulance at the resort', '2: In the backyard of the locked cottage', '3: In front of the office building at the pier'])],
  'Special Comms': [B(['Guide', 'Woods Stashing location', 'At a rock next to the "RUAF Gate" extraction.'], ['Location marked on map', 'Stashing location']),
    B(['Woods to Reserve', 'Transits are only available 1 min after raid start.'], ['', '']),
    B(['Reserve Stashing Location', 'At the sandbag position on top of the eastern storage warehouse marked with "D" ("Bunker Hermetic Door" extraction).'], ['Location marked on map', 'Stashing location'])],
  'Shaking Up the Teller': [B(['In this quest you have to find a bank case on Customs. It can be found under the bed in room 203 on the second floor of the three-story dorms building. A Dorm room 203 key is required to enter it.'], ['3 story dorms and room 203 marked on map', 'The bank case under the bed'])],
  'Big Customer': [B(['By completing either Chemical - Part 4 or Out of Curiosity, you will fail.', 'You can buy the MS2000 Marker from Prapor. After placing the marker, the player must stay alive for 30 seconds or they will have to place another beacon in the van.'], ['Warehouse marked on map', 'The warehouse with the vehicle inside.', 'The vehicle where the beacon is placed.'])],
  'Search Mission': [B(['In this quest you have to locate Prapor\'s missing convoy and the USEC camp on Woods.', 'The convoy is located in the north, on the road between the lakes that leads to the "Scav Bunker" extraction.'], ['Convoy location marked on map', 'The convoy']),
    B(['The USEC camp is located in the northwest. The west and north-west approaches to the camp are covered with landmines.'], ['Camp and landmine locations marked on map', 'The USEC camp']),
    B(['Mined areas to avoid'], ['North-west approach view that leads to the mined forested area', 'View on the mined forested area from the camp, recognized by tree stumps, corpses and craters'])],
  'Delivery From the Past': [B(['To begin, you need to have the Tarcone Director\'s office key. Once you have obtained one, head to Customs. The first place you want to visit is the red Paradigm warehouse. Extract from Customs.'], ['Warehouse marked on map', 'The warehouse', 'The office', 'The second room', 'Docs 0022 is under the desk, on top of the drawers']),
    B(['It\'s time to head to Factory. With the documents in your in raid quest inventory, head towards the Gate 3 extraction.'], ['Break room marked on map', 'The sheet metal break room where you have to place the documents'])],
  'The Door': [B(['In this quest you have to place two WI-FI Cameras in the Klimova 16A building on Streets of Tarkov. A Rusted bloody key is required. One camera has to be placed in the staircase in front of the locked door on the fourth floor, and the other one has to be placed at the heater next to the chained door in the area behind the locked door.'],
    ['Klimova 16A building location marked on map', 'Cosmonaut painting on the south side of the building', 'Main entrance to the building', 'Back entrance to the building', 'Third to fourth floor stairs with trash that has to be climbed over', 'Locked door on the fourth floor', 'First camera location at the heater next to the chained door', 'Second camera location at the trash bags in front of the locked door'])],
  'Provide Viewership': [B(['In this quest you first have to install 4 WI-FI Cameras in the industrial plant on Customs. Afterwards you have to kill any 15 targets in and around it.'], ['Kill area marked on map', 'The industrial plant']),
    B(['Camera 4 and 2 - First floor garage and northern building'], ['Camera 4: In the garage at the stacked barrels in front of the truck', 'Way from camera spot 4 to spot 2', 'Camera 2: In the northern building at brick pallets']),
    B(['Camera 1 - Third floor northern building'], ['Staircase to the third floor on the second floor', 'Camera 1: At the three blue barrels farthest from the staircase']),
    B(['Camera 3 - Second floor southern building'], ['Connector to the southern building next to the staircase on the second floor of the northern building', 'Camera 3: At the pipes to the left after leaving the connector'])]
};
const out = {};
for (const [n, blocks] of Object.entries(cases)) { const t = task(n); const r = match(t, blocks, name); out[n] = { ...where(t, r), shared: r.shared.map((x) => x.caption).join(' | ') }; }
console.log(JSON.stringify(out, null, 1));

const get = (n, i) => out[n][i];
assert.match(get('Viewer', 0), /^Placement location \[sure\]$/);           // Factory
assert.match(get('Viewer', 1), /surroundings.*\[sure\]/);                   // Woods
assert.match(get('Viewer', 2), /lighthouse.*\[sure\]/i);                    // Shoreline
assert.match(get('Anesthesia', 0), /^1: .*probable/);
assert.match(get('Anesthesia', 2), /^3: .*probable/);
assert.match(out['Anesthesia'].shared, /Locations marked on map/);
assert.match(get('Special Comms', 0), /\[sure\]/);
assert.match(get('Special Comms', 2), /\[sure\]/);
assert.match(get('Shaking Up the Teller', 0), /bank case.*\[sure\]/);
assert.strictEqual(get('Shaking Up the Teller', 1), '-');
assert.match(get('Big Customer', 1), /vehicle/);
assert.match(get('Search Mission', 0), /convoy/i);
assert.match(get('Search Mission', 1), /USEC camp/);
assert.match(get('Delivery From the Past', 0), /Docs 0022.*\[sure\]/);
assert.match(get('Delivery From the Past', 1), /break room.*\[sure\]/);
// The Door : le wiki ne dit pas quelle caméra surveille la porte ou l'escalier -> rien n'est deviné.
assert.strictEqual(get('The Door', 1), '-');
assert.strictEqual(get('The Door', 2), '-');
assert.match(out['The Door'].shared, /First camera location/);
assert.match(get('Provide Viewership', 0), /Camera 1: .*probable/);
assert.match(get('Provide Viewership', 1), /^Camera 2: .*probable/);
assert.match(get('Provide Viewership', 2), /Camera 3: .*probable/);
assert.match(get('Provide Viewership', 3), /^Camera 4: .*probable/);
console.log('guide-match: OK');
