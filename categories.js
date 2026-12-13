// Main categories and their sub-categories for sari-sari stores, 7-Eleven and OSAVE,
// with words that suggest them from a product's name ("Coke 1.5L" → Beverages › Softdrinks).
// The same list is in the phone app (lib/web/web_categories.dart): change both together.

export const TAXONOMY = [
  { main: 'Beverages', subs: [
    ['Softdrinks', 'coke, coca cola, pepsi, sprite, royal, mountain dew, 7up, 7 up, rc cola, sarsi, mug, softdrink, soda, cola'],
    ['Juice & tea', 'juice, zesto, tang, c2, nestea, minute maid, iced tea, tea, lipton, calamansi drink'],
    ['Water', 'water, absolute, wilkins, nature spring, summit'],
    ['Energy & sports drinks', 'cobra, sting, gatorade, pocari, extra joss, red bull, monster, energy drink'],
  ] },
  { main: 'Alcoholic drinks', subs: [
    ['Beer', 'beer, red horse, pale pilsen, san mig light, san miguel light, san miguel pale, cerveza negra, flavored beer, colt 45, heineken, tiger beer, strong ice, super dry'],
    ['Gin', 'gin, ginebra, gsm blue, gin bilog, kwatro kantos, frasco'],
    ['Rum', 'rum, rhum, tanduay, white castle, anejo'],
    ['Brandy', 'brandy, emperador, alfonso, fundador, generoso, primera'],
    ['Wine, vodka & others', 'wine, novellino, vodka, smirnoff, whisky, whiskey, tanduay ice, mule, lambanog, soju, alcoholic drink'],
  ] },
  { main: 'Milk & coffee', subs: [
    ['Coffee', 'coffee, nescafe, kopiko, great taste, san mig, blend 45, 3in1, 3 in 1, kape'],
    ['Chocolate drinks', 'milo, ovaltine, swiss miss, chuckie, cocoa'],
    ['Evaporated & condensed', 'evaporated, evaporada, evap, condensed, condensada, carnation, angel'],
    ['Powdered milk', 'bear brand, birch tree, nido, anchor, powdered milk, milk powder, alaska powdered'],
    ['Ready-to-drink milk', 'fresh milk, uht, milk drink, dutch mill, yakult'],
  ] },
  { main: 'Snacks', subs: [
    ['Chips', 'chips, chip, piattos, nova, chippy, oishi, cracklings, clover, vcut, v cut, pringles, tostillas, boy bawang, mr chips, potato'],
    ['Biscuits & crackers', 'biscuit, biscuits, cracker, crackers, skyflakes, sky flakes, fita, rebisco, cream o, hansel, magic flakes, presto, oreo, marie, wafer, cookies, cookie'],
    ['Candies & chocolates', 'candy, candies, mentos, chocolate, cloud 9, choc nut, chocnut, hany, flat tops, haw haw, lollipop, gum, snickers, kitkat, kit kat, toblerone'],
    ['Bread & cakes', 'bread, pandesal, loaf, cake, rolls, mamon, gardenia, lemon square, cupcake, ensaymada'],
  ] },
  { main: 'Noodles', subs: [
    ['Cup noodles', 'cup noodles, cup, yakisoba cup'],
    ['Pancit canton', 'pancit canton, canton, chilimansi, kalamansi canton'],
    ['Instant noodles', 'lucky me, payless, nissin, mami, instant noodles, noodles, noodle, ramen, batchoy'],
    ['Pasta & bihon', 'spaghetti, pasta, macaroni, bihon, sotanghon, misua, miki'],
  ] },
  { main: 'Canned goods', subs: [
    ['Canned fish', 'sardines, sardine, tuna, mackerel, ligo, mega, century, bangus, salmon'],
    ['Canned meat', 'corned beef, corned, meat loaf, beef loaf, luncheon, spam, vienna, liver spread, reno, argentina, maling'],
    ['Canned fruits & vegetables', 'fruit cocktail, pineapple chunks, peaches, mushroom, pork and beans, beans, whole kernel, tomato sauce can'],
  ] },
  { main: 'Condiments', subs: [
    ['Soy sauce & vinegar', 'soy sauce, toyo, silver swan, datu puti, vinegar, suka'],
    ['Fish sauce & bagoong', 'patis, fish sauce, bagoong, oyster sauce'],
    ['Ketchup & sauces', 'ketchup, catsup, sauce, mayonnaise, mayo, hot sauce, spaghetti sauce, sweet chili'],
    ['Seasonings & mixes', 'magic sarap, knorr, cubes, seasoning, sinigang, mix, pepper, paminta, vetsin, ajinomoto, msg, gata'],
    ['Cooking oil', 'cooking oil, oil, minola, baguio, palm olein, canola'],
  ] },
  { main: 'Rice & dry goods', subs: [
    ['Rice', 'rice, bigas, dinorado, sinandomeng, jasmine'],
    ['Sugar & salt', 'sugar, asukal, salt, asin'],
    ['Flour & baking', 'flour, harina, baking, yeast, cornstarch'],
    ['Eggs', 'egg, eggs, itlog'],
  ] },
  { main: 'Personal care', subs: [
    ['Shampoo & conditioner', 'shampoo, conditioner, sunsilk, creamsilk, cream silk, head and shoulders, head shoulders, clear, rejoice, pantene'],
    ['Toothpaste & oral care', 'toothpaste, colgate, close up, closeup, hapee, toothbrush, mouthwash'],
    ['Soap & body wash', 'soap, safeguard, dove, bath, body wash, sabon, palmolive, lux, bioderm'],
    ['Feminine care', 'sanitary napkin, napkin, modess, whisper, pantyliner'],
    ['Deodorant & others', 'deodorant, rexona, cotton, alcohol, lotion, baby powder, powder, cologne'],
  ] },
  { main: 'Household', subs: [
    ['Detergent & fabric care', 'detergent, tide, ariel, surf, champion, pride, downy, fabcon, fabric, laundry, breeze, perla, bleach, zonrox'],
    ['Dishwashing', 'dishwashing, dishwash, joy, axion, smart dish'],
    ['Cleaning & insecticide', 'cleaner, disinfectant, lysol, baygon, insecticide, mosquito, katol, domex, muriatic'],
    ['Tissue & paper', 'tissue, tisyu, toilet paper, paper towel, table napkin'],
    ['Batteries & others', 'battery, batteries, eveready, matches, posporo, candle, kandila, lighter, bulb'],
  ] },
  { main: 'Frozen & chilled', subs: [
    ['Hotdog & sausages', 'hotdog, hot dog, tender juicy, longganisa, tocino, nuggets, chicken, embutido'],
    ['Ice cream & ice', 'ice cream, ice, popsicle, selecta, ice candy'],
  ] },
  { main: 'Baby care', subs: [
    ['Diapers', 'diaper, diapers, eq, huggies, pampers, drypers'],
    ['Baby wipes & others', 'baby wipes, wipes, baby oil, baby bath'],
  ] },
];

// Order of the checks: a more specific group first ("laundry soap" is detergent, not body soap;
// "powdered milk" is milk, not baby powder; "cup noodles" before noodles).
const ORDER = [
  'Alcoholic drinks/Wine, vodka & others', 'Alcoholic drinks/Beer', 'Alcoholic drinks/Gin', 'Alcoholic drinks/Rum', 'Alcoholic drinks/Brandy',
  'Household/Detergent & fabric care', 'Milk & coffee/Powdered milk', 'Milk & coffee/Evaporated & condensed',
  'Noodles/Cup noodles', 'Noodles/Pancit canton', 'Frozen & chilled/Ice cream & ice', 'Personal care/Feminine care',
  'Household/Tissue & paper', 'Baby care/Diapers', 'Baby care/Baby wipes & others',
];

const RULES = (() => {
  const all = TAXONOMY.flatMap((t) => t.subs.map(([sub, words]) => ({
    main: t.main, sub, words: words.split(',').map((w) => w.trim().toLowerCase()).filter(Boolean),
  })));
  const key = (r) => `${r.main}/${r.sub}`;
  return [...ORDER.map((k) => all.find((r) => key(r) === k)).filter(Boolean), ...all.filter((r) => !ORDER.includes(key(r)))];
})();

const clean = (s) => ` ${String(s).toLowerCase().normalize('NFD').replace(/[\u0300-\u036f]/g, '').replace(/&/g, ' and ').replace(/[^a-z0-9]+/g, ' ').trim()} `;

/** Best main and sub-category for a product name, or null if no word matches. */
export function suggestCategory(name) {
  const n = clean(name);
  if (n.trim() === '') return null;
  for (const r of RULES) {
    if (r.words.some((w) => n.includes(clean(w)))) return { main: r.main, sub: r.sub };
  }
  return null;
}

/** "Beverages › Softdrinks", or just the main. */
export const categoryLabel = (p) => [p.category, p.subcategory].filter(Boolean).join(' › ');

/** Main categories that may be sold only to buyers 18 years old and above. */
export const ADULT_MAINS = ['Alcoholic drinks', 'Tobacco'];
export const isAdultOnly = (p) => ADULT_MAINS.includes(p?.category);
