/* Uncommon: song titles.
   A new song's title is also its seed, so the title alone brings the song back. Any word of A can meet any word
   of B and C, so every word has to stay kind in every pairing: no creatures, bodies, people, food, weapons,
   illness, darkness, damage, or politics, no plain skin-tone colours, and nothing with a rude second meaning.
   Removing a word only means that titles using it stop being recognised.
   New sounds need new words. A title must always bring back the same music, so sounds made after the first titles
   are only picked at random in songs whose title has a word from the matching batch in MORE (see LATER in compose.js).
   For new sounds, add a new batch at the end of MORE; never add words to a batch that people have already used. */
(function (root, make) { if (typeof module === 'object' && module.exports) module.exports = make(); else root.Titles = make(); })(typeof self !== 'undefined' ? self : this, function () {
  'use strict';
  const A = ('Patient Polite Borrowed Generous Curious Cheerful Gentle Friendly Magnetic Sideways Winding Wandering Eager Merry Jolly Breezy Sunny Dapper Nimble Playful Hopeful Bashful Musical Whistling Humming Dancing Skipping Drifting Floating Sailing Gliding Twirling ' +
    'Spinning Rolling Bouncing Strolling Roaming Restful Careful Clever Witty Quirky Whimsical Dreamy Peaceful Tranquil Serene Placid Mellow Modest Humble Earnest Honest Loyal Faithful Trusty Steady Sturdy Tidy Tiny Little Pocket Portable Folding Elastic Bendy ' +
    'Wobbly Zigzag Spiral Roundabout Looping Tilted Diagonal Angular Oblong Oval Rounded Seventh Eleventh Thirteen Twelfth Ninth Fifteenth Weekend Tuesday Thursday Springtime Summer Autumn Midsummer Morning Evening Noonday Twilight Moonlit Starry Sunlit Lamplit ' +
    'Glowing Gleaming Shimmering Sparkling Twinkling Radiant Lustrous Luminous Bright Brisk Lively Jaunty Perky Spry Zesty Bubbly Fizzy Giddy Gleeful Joyful Thankful Welcome Neighbourly Helpful Kindly Tender Thoughtful Studious Attentive Inventive Ingenious Handy ' +
    'Crafty Artful Graceful Elegant Fancy Dashing Splendid Grand Noble Stately Regal Majestic Lofty Airy Tidal Coastal Alpine Lunar Solar Orbital Cosmic Celestial Stellar Northern Southern Eastern Western Distant Nearby Local Travelling Seasonal Annual Daily ' +
    'Hourly Punctual Prompt Unhurried Leisurely Easygoing Carefree Contented Satisfied Delighted Amused Intrigued Surprised Unusual Uncommon Unlikely Uncanny Peculiar Singular Novel Original Imaginary Invented Secondhand Handmade Homespun Tailored Polished Varnished Gilded ' +
    'Ornate Decorated Festive Ceremonial Symmetrical Balanced Harmonic Melodic Rhythmic Lyrical Poetic Adventurous Fearless Spirited Buoyant Weightless').split(' ').filter(w => !/^(Uncanny|Satisfied|Tender|Bendy)$/.test(w));
  const B = ('Velvet Copper Amber Paper Silver Golden Bronze Brass Pewter Nickel Cobalt Indigo Violet Lilac Lavender Mauve Plum Coral Scarlet Crimson Ruby Garnet Vermilion Tangerine Apricot Saffron Marigold Mustard Ochre Umber Sienna Terracotta Chestnut Maple Walnut Cedar Willow Birch Bamboo ' +
    'Wicker Rattan Linen Woollen Denim Corduroy Flannel Satin Silken Felt Tweed Tartan Gingham Paisley Plaid Striped Speckled Dotted Dappled Checkered Quilted Knitted Woven Braided Embroidered Beaded Tasselled Pleated Laced Ribboned Feathered Mossy Leafy Clover Heather Juniper Jasmine Primrose ' +
    'Bluebell Buttercup Daisy Poppy Tulip Orchid Lotus Fern Ivy Sage Basil Thyme Mint Emerald Jade Olive Teal Turquoise Azure Cerulean Sapphire Topaz Opal Pearl Quartz Marble Granite Slate Sandstone Limestone Porcelain Ceramic Clay Enamel Lacquer Mosaic Glass Mirrored Tinted Painted ' +
    'Stencilled Printed Inked Papier Cardboard Wooden Timber Driftwood Oaken Pine Aspen Hazel Rosewood Mahogany Teak Plywood Tin Chrome Platinum Titanium Zinc Steel Wire Neon Pastel Sepia Prismatic Iridescent Opaline Pearly Frosted Misty Cloudy Rainy Snowy Breezeway Seaside Lakeside Riverside Harbour ' +
    'Meadow Garden Orchard Hillside Island Desert Prairie Valley Canyon Lagoon').split(' ').filter(w => !/^(Papier|Breezeway|Orchid|Harbour|Garden|Orchard|Laced|Poppy|Plum|Mirrored)$/.test(w));
  const D = ('Kettle Staircase Parade Umbrella Clockwork Orchard Telephone Carousel Harbour Compass Bicycle Lantern Satellite Ladder Mirror Windmill Teapot Pinwheel Lighthouse Postcard Cathedral Weather Teacup Teaspoon Saucer Button Buttonhole Thimble Bobbin Spindle Ribbon Tapestry Blanket Pillow Hammock ' +
    'Armchair Rocker Bookcase Bookshelf Bookmark Notebook Envelope Letterbox Almanac Atlas Calendar Dictionary Library Museum Gallery Theatre Pavilion Gazebo Veranda Balcony Terrace Courtyard Archway Doorway Doorbell Hallway Corridor Attic Cottage Cabin Bungalow Greenhouse Treehouse Farmhouse Boathouse Barn Meadow ' +
    'Garden Glade Grove Thicket Hedgerow Footpath Pathway Boulevard Avenue Crossroads Roundabout Bridge Viaduct Aqueduct Canal River Brook Waterfall Fountain Lagoon Island Peninsula Archipelago Shoreline Boardwalk Lifeboat Sailboat Rowboat Ferry Canoe Kayak Gondola Schooner Raft Anchor Rudder Dinghy ' +
    'Tricycle Scooter Tandem Tramway Trolley Caravan Wagon Carriage Locomotive Railway Platform Timetable Signpost Milestone Weathervane Barometer Sundial Hourglass Stopwatch Metronome Gramophone Radio Transistor Antenna Telescope Periscope Kaleidoscope Microscope Projector Lampshade Chandelier Candlestick Lamppost ' +
    'Bonfire Fireplace Snowglobe Snowflake Raindrop Rainbow Sunbeam Moonbeam Starlight Daybreak Horizon Constellation Comet Planet Galaxy Orbit Nebula Observatory Balloon Zeppelin Glider Kite Parasol Pocket Mitten Cardigan Waistcoat Slipper Suitcase Backpack Basket Hamper Picnic Marketplace Bakery Workshop Toolbox Easel ' +
    'Sketchbook Paintbrush Palette Mosaic Puzzle Riddle Crossword Chessboard Domino Yoyo Trampoline Seesaw Jigsaw Playground Festival Carnival Jubilee Holiday Voyage Expedition Souvenir Keepsake Invitation Riverbank Hilltop Mountain Volcano Glacier Cloudbank Breeze Zephyr Drizzle Puddle Pebble Seashell Geyser Oasis Labyrinth Pagoda Tulip Sunflower Dandelion Acorn Pinecone').split(' ')
    .filter(w => !/^(Buttonhole|Rocker|Jigsaw|Bonfire|Volcano|Geyser|Attic|Raft|Lifeboat|Locomotive|Railway|Platform|Canal|Barn|Harbour|Drizzle|Snowflake)$/.test(w));
  const MORE = [
    /* batch 1: kashakas, kora, duduk, reverse echo */
    ['Amiable Cordial Courteous Devoted Diligent Dignified Effortless Enchanted Everyday Exquisite Fanciful Fluttering Fragrant Glittering Gracious Heartfelt Hospitable Idyllic Inspired Jubilant Lilting Meandering Meditative Optimistic Panoramic Pleasant Quaint Refreshing Resonant Reversible Rotating Scenic Sincere Soothing Sprightly Swaying Tuneful Undulating Unfolding Uplifting Upbeat Vibrant Wholesome Wondrous Zippy Fourteenth Wednesday Saturday ',
      'Amethyst Aquamarine Burgundy Citrine Celadon Chartreuse Periwinkle Magenta Fuchsia Malachite Moonstone Sunstone Cashmere Velour Chenille Muslin Calico Chintz Damask Brocade Crochet Taffeta Canvas Argyle Cypress Spruce Sycamore Magnolia Camellia Hibiscus Wisteria Lupin Lilypad Snowdrop Seagrass Parchment Origami Filigree Latticed Scalloped Gossamer Sequined Spangled Tiled Terrazzo Stucco Travertine Soapstone Woodland Highland Fjord Sunset',
      'Abacus Aquarium Arboretum Arcade Astrolabe Beanbag Billboard Bandstand Bookshop Bookstall Carpet Clocktower Cupboard Daydream Doorstep Drawbridge Escalator Flowerpot Footbridge Footstool Funicular Globe Houseboat Inkwell Jamboree Lakeshore Letterhead Marquee Moonrise Sunrise Necklace Notepad Overture Paddleboat Paperclip Pendulum Pergola Pinball Plaza Promenade Pulley Quilt Rosette Sandcastle Scrapbook Serenade Skylight Snowfall Songbook Spyglass Stepladder Telegram Toyshop Treetop Turnstile Unicycle Vestibule Whirligig Windchime Workbench Wristwatch Cartwheel Fanfare Hopscotch Marionette Monorail Tugboat Velodrome Waterwheel']
  ].map(b => b.map(l => l.trim().split(/ +/)));
  /* songs saved before titles had three words: title, then the seed they were made from */
  const OLD = { 'patient-amber-lighthouse': 'wcbadp', 'magnetic-paper-postcard': 'gwj7t2', 'breezy-lilac-weather': 'jp7w2m', 'patient-golden-orchard': 'cux40e', 'mellow-silver-satellite': 'hmc0ss', 'playful-coral-carousel': 'ojuqr5',
    'sideways-maple-staircase': 'mdt3bm', 'floating-pearl-satellite': 'kufxdt', 'polite-velvet-teapot': '5ibilw', 'winding-copper-teapot': 'eiwtru', 'winding-indigo-bicycle': 'om3h4e', 'musical-bronze-teaspoon': 'zhe6jh' };
  const NEW = Object.fromEntries(Object.entries(OLD).map(e => [e[1], e[0]])), real = s => OLD[s] || s;
  const uniq = l => [...new Set(l)].filter(w => w.length < 11 && !/^(Local|Tiny|Umber|Teak|Printed|Pearly)$/.test(w)), W = [uniq(A), uniq(B), uniq(D)].map((l, i) => l.concat(...MORE.map(b => b[i]))), low = W.map(l => new Map(l.map(w => [w.toLowerCase(), w])));
  const words = t => String(t).toLowerCase().replace(/[^a-z]+/g, ' ').trim().split(' ');
  const pick = l => l[Math.floor(Math.random() * l.length)];
  /* which batch of new words a title reaches into, 0 for none */
  const batch = W.map((_, i) => new Map(MORE.flatMap((b, n) => b[i].map(w => [w.toLowerCase(), n + 1]))));
  function gen(s) { return title(s) ? Math.max(...String(NEW[s] || s).split('-').map((x, i) => batch[i].get(x) || 0)) : 0; }
  /* a fresh title, as a seed: patient-velvet-orchard. Three in five have a new word, so new sounds do turn up. */
  function seed() { const fresh = Math.random() < .6; for (;;) { const w = W.map(pick).map(x => x.toLowerCase()); if (new Set(w).size === 3 && w.join('-').length < 28 && !OLD[w.join('-')] && gen(w.join('-')) > 0 === fresh) return w.join('-'); } }
  function title(s) { const w = String(NEW[s] || s).split('-'); return w.length === 3 && w.every((x, i) => low[i].has(x)) ? w.map((x, i) => low[i].get(x)).join(' ') : null; }
  /* read a typed title, forgiving a slip or two in one of its words */
  function find(text, distance) {
    const w = words(text); if (w.length !== 3) return null; let slips = 0;
    const o = w.map((x, i) => { if (low[i].has(x)) return x; slips++; if (x.length < 4) return null; const near = [...low[i].keys()].map(k => [distance(x, k), k]).sort((a, b) => a[0] - b[0]); return near[0][0] <= (x.length > 6 ? 2 : 1) && near[1][0] > near[0][0] ? near[0][1] : null; });
    return o.includes(null) || slips > 1 ? null : { seed: real(o.join('-')), exact: !slips };
  }
  return { seed, title, find, real, gen, W, MORE };
});
