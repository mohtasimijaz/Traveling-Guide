// Picks the sample photo that matches what a place really is, for places without a photo of their
// own. Order of evidence: brand, then the name ("Student Biryani", "Adiala Jail", "Eiffel Tower"),
// then the cuisine tag, then the kind of place. When nothing says what a place is, a neutral photo
// (a restaurant room, the city's skyline) is used rather than a specific dish or building.
// Pure logic with no images, so it can be checked against every place in the database.
import type { Category } from './types';

export const PHOTO_KEYS = [
  // Food
  'food_biryani', 'food_pizza', 'food_burger', 'food_fried_chicken', 'food_bbq', 'food_karahi', 'food_nihari', 'food_chai',
  'food_chai_dhaba', 'food_coffee', 'food_ice_cream', 'food_donuts', 'food_bakery', 'food_cake', 'food_naan', 'food_juice',
  'food_roll', 'food_shawarma', 'food_sandwich', 'food_chinese', 'food_japanese', 'food_fish', 'food_chaat', 'food_halwa_puri',
  'food_pulao', 'food_paratha', 'food_sweets', 'food_fries', 'food_gola', 'food_samosa', 'food_pasta', 'food_steak', 'food_mexican',
  'food_soup', 'food_buffet', 'food_bubble_tea', 'food_desi', 'food_fast_food', 'food_cafe', 'food_food_court', 'food_restaurant',
  // Stay
  'stay_hotel', 'stay_luxury', 'stay_guest_house', 'stay_apartment', 'stay_hostel',
  // Visit
  'visit_park', 'visit_playground', 'visit_ground', 'visit_garden', 'visit_lake', 'visit_beach', 'visit_viewpoint', 'visit_mall',
  'visit_bazaar', 'visit_veg_market', 'visit_cloth_market', 'visit_shrine', 'visit_tomb', 'visit_merewether', 'visit_fort',
  'visit_stupa', 'visit_frere_hall', 'visit_museum', 'visit_gallery', 'visit_theme_park', 'visit_zoo', 'visit_aquarium',
  'visit_eiffel', 'visit_mazar_quaid', 'visit_pakistan_monument', 'visit_faisal_mosque', 'visit_badshahi', 'visit_church', 'visit_temple', 'visit_gurdwara',
  'visit_monument', 'visit_gate', 'visit_haveli', 'visit_ruins', 'visit_waterfall', 'visit_hills', 'visit_village',
  'visit_display', 'food_street', 'visit_gt_road', 'visit_ilaco_house', 'visit_icon_tower',
  // Essentials
  'need_mosque', 'need_imambargah', 'need_bank', 'need_atm', 'need_hospital', 'need_clinic', 'need_dental', 'need_eye', 'need_lab',
  'need_pharmacy', 'need_fuel', 'need_cng', 'need_supermarket', 'need_mobile', 'need_police', 'need_prison', 'need_bus', 'need_toilet',
] as const;

export type PlacePhotoKey = (typeof PHOTO_KEYS)[number];

export interface PhotoSubject {
  /** Picks which of a type's photos this place shows, the same one every time. */
  id?: string;
  category: Category;
  kind?: string;
  name?: string;
  cuisine?: string;
  brand?: string;
  city?: string;
}

type Rule = [RegExp, PlacePhotoKey];

/** First match wins: the most specific evidence is listed first. */
const FOOD_NAME: Rule[] = [
  // Chains, by what they actually sell (brand names are also tagged in Urdu in OpenStreetMap)
  [/\bkfc\b|kentucky|کینٹکی|کے ایف سی|broast|zinger|fried chicken|crispy chicken|krispy|crispy connection|\bwings\b|\bnuggets?\b/, 'food_fried_chicken'],
  [/nando|kababjees|kabab ?jees/, 'food_bbq'],
  [/mcdonald|مکڈونلڈ|مكدونالدز|burger king|برگر کنگ|hardee|ہارڈیز|johnny rockets|wimpy|wimpee|\bburgers?\b|\bbun ?kebab|\bbun kabab/, 'food_burger'],
  [/pizza|پیزا|domino|ڈومینوز|papa john|cheezious|cheesy|\bcheese\b/, 'food_pizza'],
  [/subway|سب وے|sandwich|panini|\bsubs?\b/, 'food_sandwich'],
  [/dunkin|ڈنکن|donut|doughnut/, 'food_donuts'],
  [/bubble tea|\bboba\b|kung fu tea/, 'food_bubble_tea'],
  [/gloria jean|گلوریا|espresso|\bcosta\b|tim horton|coffee bean|second cup|starbucks|coffee|cafe amazon|café amazon|\bbrew(ery|ing)?\b|\bbarista/, 'food_coffee'],
  [/baskin|ice ?cream|icecream|gelato|kulfi|frozen yog|\bsoft(y| swirl)\b|swirl|creamery|sundae|\bcone\b/, 'food_ice_cream'],
  [/gola ?ka?ba?b/, 'food_bbq'],
  [/\bgola\b|baraf ?gola/, 'food_gola'],
  // Dishes in the name
  [/bi?ri?yani|بریانی|biriani|briyani/, 'food_biryani'],
  [/pulao|pulav|palao|kabuli/, 'food_pulao'],
  [/nihari|nehari|nahari|haleem|daleem|\bpaye\b|\bpaya\b|siri ?paye/, 'food_nihari'],
  [/karahi|karhai|shinwari|namak ?mandi/, 'food_karahi'],
  [/steak|ribeye|rib ?eye/, 'food_steak'],
  [/\bbbq\b|bar ?b ?q|bar\. ?b\. ?q|bar ?b ?r ?q|bar-b-q|bar ?b ?cue|barbe?cue|barb ?q|باربی ?کیو|tikka|kabab|kebab|kabob|seekh|\bboti\b|sajji|chargha|\bgrill|tandoo?ri/, 'food_bbq'],
  [/shawarma|shawerma|doner|\bwraps?\b/, 'food_shawarma'],
  [/\brolls?\b|kathi|paratha roll/, 'food_roll'],
  [/chaat|\bchat\b|chatkhar|gol ?gapp?(a|ay|e)|golgapp|pani ?puri|panipuri|dahi ?bh?al+a|dahi ?bara/, 'food_chaat'],
  [/halwa ?(puri|poori|pori)|\bpuri\b|\bpoori\b|nashta|breakfast/, 'food_halwa_puri'],
  [/paratha/, 'food_paratha'],
  [/samosa|samoosa|pakora|pakoda|kachori|nimco|nimko/, 'food_samosa'],
  [/fish|seafood|sea food|prawn|machli|machhi/, 'food_fish'],
  [/\bfries\b|french fry|\bchips\b|potato|loaded|\boptp\b/, 'food_fries'],
  [/sushi|ramen|japanese|teriyaki|tokyo|\bnoodle bar/, 'food_japanese'],
  [/chinese|\bchina\b|\bchow\b|noodle|dragon|szechuan|sichuan|\bwok\b|thai|korean|chopstick|ginsoy|\bdim ?sum|asian|hot ?pot|khausa|khaousa|khow ?suey/, 'food_chinese'],
  [/juice|shake|smoothie|falooda|lassi|sharbat|\bjuicer/, 'food_juice'],
  [/pasta|italian|spaghetti|lasagn/, 'food_pasta'],
  [/taco|mexican|burrito|nacho/, 'food_mexican'],
  [/\bcakes?\b|dessert|brownie|chocolate|patisserie|cupcake|waffle|pancake/, 'food_cake'],
  [/mithai|sweets|sweet house|jalebi|rabri|kheer|confectioner|\bhalwa\b/, 'food_sweets'],
  [/baker|bakery|sheermal|\bbread|cookies|biscuit|rusk/, 'food_bakery'],
  [/\bnaan\b|\bnan\b|\broti\b|tandoor|kulcha|taftan|chapp?att?i/, 'food_naan'],
  [/afghan/, 'food_pulao'], // An Afghan place with no dish in its name: Kabuli pulao
  [/\bsnacks?\b/, 'food_samosa'], // A Pakistani "snack bar": samosas and pakoras
  [/\bsoup/, 'food_soup'],
  [/quett?a|queta|کوئٹہ|dhaba/, 'food_chai_dhaba'],
  [/\bchai\b|\btea\b|qahwa|kahwa|piyala|pyala|chainak|\bchaye?\b|چائے|baithak|بیٹھک/, 'food_chai'],
  [/cater|buffet|banquet|marquee/, 'food_buffet'],
  [/food street|port grand/, 'food_street'],
  [/food ?court/, 'food_food_court'],
];

const FOOD_CUISINE: Rule[] = [
  [/fried_chicken|chicken|broast|wings|zinger|nuggets/, 'food_fried_chicken'],
  [/burger/, 'food_burger'],
  [/pizza/, 'food_pizza'],
  [/donut/, 'food_donuts'],
  [/bubble_tea/, 'food_bubble_tea'],
  [/coffee/, 'food_coffee'],
  [/ice_cream|frozen_yogurt/, 'food_ice_cream'],
  [/sandwich/, 'food_sandwich'],
  [/biryani/, 'food_biryani'],
  [/pulao|afghan|arab/, 'food_pulao'],
  [/steak/, 'food_steak'],
  [/barbecue|kebab|grill/, 'food_bbq'],
  [/shawarma|wraps/, 'food_shawarma'],
  [/fish|seafood/, 'food_fish'],
  [/fries/, 'food_fries'],
  [/samosa/, 'food_samosa'],
  [/ramen|japanese|sushi/, 'food_japanese'],
  [/chinese|asian|thai|korean|noodle/, 'food_chinese'],
  [/pasta|italian/, 'food_pasta'],
  [/mexican/, 'food_mexican'],
  [/dessert|chocolate|kheer|cake/, 'food_cake'],
  [/juice|shake|cold_drinks/, 'food_juice'],
  [/\btea\b|chai/, 'food_chai'],
  [/breakfast/, 'food_halwa_puri'],
  [/regional|pakistani|indian|local|traditional|dhaba|lunch|dinner|beef/, 'food_desi'],
  [/american|fast_food|diner/, 'food_fast_food'],
];

/** Names that read like a Pakistani "hotel" (eatery) or home-style kitchen. */
const DESI_NAME = /hotel|hotal|restaurant|resturant|darbar|pakwa+n|kitchen|lahori|dehli|delhi|baloch|peshawari|khyber|\bkhan\b|bismillah|madina|makkah|haji|dera|degh|handi|tikka house|zaiqa|ghousia/;

function foodPhoto(text: string, cuisine: string, kind: string): PlacePhotoKey {
  for (const [re, key] of FOOD_NAME) if (re.test(text)) return key;
  for (const [re, key] of FOOD_CUISINE) if (re.test(cuisine)) return key;
  if (kind === 'ice_cream') return 'food_ice_cream';
  if (kind === 'food_court') return 'food_food_court';
  // A "hotel", "pakwan centre" or "restaurant" in Pakistan serves home-style food, whatever OpenStreetMap calls it.
  if (/hotel|hotal|pakwa+n|restaurant|resturant|resturent/.test(text)) return 'food_desi';
  if (kind === 'cafe' || /\bcaf(e|é)\b|\bcaf\b|lounge|bistro/.test(text)) return 'food_cafe';
  if (kind === 'fast_food') return 'food_fast_food';
  if (DESI_NAME.test(text)) return 'food_desi';
  return 'food_restaurant';
}

const LUXURY = /marriott|serena|avari|pearl continental|\bp\.?c\.? hotel|\bramada\b|m(o|ö)venpick|hilton|sheraton|regent plaza|beach luxury|crowne? plaza|best western|holiday inn|grand hyatt|ambassador hotel/;

function stayPhoto(text: string, kind: string): PlacePhotoKey {
  // Many "hotels" in OpenStreetMap are really chai and food places ("Quetta Hotel", "Bismillah Hotel & Restaurant").
  const lodging =
    ['apartment', 'guest_house', 'hostel', 'motel'].includes(kind) ||
    /guest|lodge|\binn\b|residenc|rooms|hostel|suites|apartment|villa|motel|cottage|rest ?house|farm ?house/.test(text);
  if (!lodging && /quetta|chai|\btea\b|cafe|restaurant|resturant|\bnan\b|naan|pakwan|sheermal|biryani|karahi|tikka|kabab|nihari|dhaba|handi|\bcorner\b|kitchen|\bfoods?\b/.test(text)) return foodPhoto(text, '', 'restaurant');
  if (LUXURY.test(text)) return 'stay_luxury';
  if (kind === 'hostel' || /hostel|\bboys\b|\bgirls\b|dormitor|\bmess\b/.test(text)) return 'stay_hostel';
  if (kind === 'apartment' || /apartment|appartment|\bflats?\b|suites|residenc/.test(text)) return 'stay_apartment';
  if (kind === 'guest_house' || kind === 'motel' || /guest|lodge|\binn\b|cottage|villa|rest ?house/.test(text)) return 'stay_guest_house';
  return 'stay_hotel';
}

const ANIMALS = /\blions?\b|tiger|elephant|giraffe|zebra|\bdeer\b|black ?buck|chimpanzee|monkey|\bbears?\b|tortoise|turtle|ostrich|crocodile|peacock|parrot|\bsnakes?\b|hippo|rhino|\bbirds?\b|flamingo|\bwhale/;

function visitPhoto(text: string, kind: string): PlacePhotoKey | null {
  if (/eiffel/.test(text)) return 'visit_eiffel';
  // Landmarks with a real photo of their own.
  if (/sher shah suri|historic gt road/.test(text)) return 'visit_gt_road';
  if (/ilaco house/.test(text)) return 'visit_ilaco_house';
  if (/icon tower/.test(text)) return 'visit_icon_tower';
  // Historic places whose names don't say what they are, matched to their kind by hand.
  if (/ranchor ?e? ?lines?/.test(text)) return 'visit_haveli';
  if (/wall of edhi|^quaid-e-azam muhammad ali jinnah\b/.test(text.trim())) return 'visit_monument';
  if (/sarang khan gakhar|fazal shah kalyami|شیخ غلام محمد/.test(text)) return 'visit_tomb';
  if (/roundabout/.test(text)) return 'visit_monument';
  if (/mazar[- ]?e[- ]?quaid|mausoleum of quaid|quaid[- ]?e[- ]?azam mausoleum|jinnah mausoleum/.test(text)) return 'visit_mazar_quaid';
  if (/pakistan monument/.test(text) && !/museum/.test(text)) return 'visit_pakistan_monument';
  if (/faisal (masjid|mosque)|shah faisal masjid/.test(text)) return 'visit_faisal_mosque';
  if (/badshahi/.test(text)) return 'visit_badshahi';
  if (/food street|port grand/.test(text)) return 'food_street';
  if (kind === 'zoo' || /\bzoo\b|safari park|wildlife park|bird park|aviary|reptile/.test(text) || (kind === 'attraction' && ANIMALS.test(text))) return 'visit_zoo';
  // Food places that OpenStreetMap lists as historic or attractions ("Banday Bhai Halwa Paratha")
  if (/halwa|paratha|biryani|restaurant|\bhotel\b|\bcafe\b|kabab|\bchai\b|sweets|food|\bbbq\b|tikka|karahi|pizza|burger/.test(text)) return foodPhoto(text, '', 'restaurant');
  if (/hostel/.test(text)) return 'stay_hostel';
  if (kind === 'aquarium' || /aquarium|fish house/.test(text)) return 'visit_aquarium';
  if (kind === 'theme_park' || /sindbad|wonderland|funland|amusement|joyland|fun ?city|play ?land|go ?kart|water ?park|aqua ?park|fun ?zone/.test(text)) return 'visit_theme_park';
  if (/stupa|jaulian|julian|mohra moradu|sirkap|taxila|monast(e|a)ry|\bmounds?\b/.test(text) && !/museum/.test(text)) return 'visit_stupa';
  if (/wedding|marriage|marquee|banquet/.test(text)) return 'food_buffet';
  if (/\bfort\b|\bqila\b|\bqilla\b/.test(text)) return 'visit_fort';
  // Old sites around Taxila and the Margallas: ruins and mounds, and the caves and falls of the hills.
  if (/\bruins?\b|\bsite\b|dheri|complex of monuments|group of buildings|sirsukh|\bmohra\b|\bgiri\b/.test(text)) return 'visit_ruins';
  // Caves here are rock shelters in the Margalla and Khanpur hills: the rocky hills photo.
  if (/\bcaves?\b|\bghar\b/.test(text)) return 'visit_hills';
  if (/waterfall|\bfalls\b|aabshar|abshar/.test(text)) return 'visit_waterfall';
  // A saint's name alone ("Hazrat ...", "... Baba") means a shrine, unless it is a park or road named after them.
  const namedAfter = /\bpark\b|\bbagh\b|garden|\broad\b|colony|\btown\b|school|chowk/.test(text);
  if (/shrine|dargah|dargha|dagah|darbar|\bmazar\b|ziarat|\bastana\b|khanka?h|khanqa|chilla ?gah|درگاہ|دربار|مزار/.test(text) || (!namedAfter && /\bbaba\b|hazrat|bukhari/.test(text))) {
    return 'visit_shrine';
  }
  if (/\btomb|maqbara|mausoleum|makli|chaukhandi|\bqabr|\bqabar/.test(text)) return 'visit_tomb';
  if (/church|cathedral|chapel|parish|christ the king/.test(text)) return 'visit_church';
  if (/mandir|mandar|\btemple\b|dar-?e-?meh?er|agiary/.test(text)) return 'visit_temple';
  if (/gurdwara|gurudwara/.test(text)) return 'visit_gurdwara';
  if (/masjid|mosque/.test(text)) return 'need_mosque';
  if (kind === 'museum' || /museum|planetarium|science (centre|center)|archives/.test(text)) return 'visit_museum';
  if (kind === 'gallery' || /gallery|art (centre|center|council)/.test(text)) return 'visit_gallery';
  if (kind === 'beach' || /beach|sea ?view|hawkes ?bay|clifton front/.test(text)) return 'visit_beach';
  if (/\blake\b|\bdam\b|lake ?view|jheel|\bpond\b/.test(text)) return 'visit_lake';
  // Homes and offices that are tagged as viewpoints: no photo rather than a hilltop view.
  if (kind === 'viewpoint' && /\bh ?#|\bhouse\b|\bst\.? ?\d|\boffice\b|ogdc/.test(text)) return null;
  if (kind === 'viewpoint' || /view ?point|daman[- ]?e[- ]?koh|pir sohawa|shakarparian|lookout/.test(text)) return 'visit_viewpoint';
  if (/children'?s? play ?ground|\bplay ?ground\b/.test(text)) return 'visit_playground';
  if (/flower (show|exhibition)/.test(text)) return 'visit_garden';
  // Parks first: "Ladies Park" is a park, not a cloth market.
  const parky = kind === 'park' || kind === 'garden' || /\bpark\b|\bbagh\b|\bbaag\b|\bgardens?\b/.test(text);
  if (parky) {
    if (/cricket|stadium|football|hockey|\bground\b|sports (complex|club)|\bgolf|polo/.test(text)) return 'visit_ground';
    if (/child|kids|play ?ground|playland|family park|tot ?lot|swings/.test(text)) return 'visit_playground';
    if (kind === 'garden' || /garden|\bbagh\b|\bbaag\b|botanical|\brose\b|flower/.test(text)) return 'visit_garden';
    return 'visit_park';
  }
  // Markets and malls
  if (/vegetable|sabzi|\bfruit|mandi|meat market|fish market|machhi|machli|\bmeat\b/.test(text)) return 'visit_veg_market';
  if (/cloth|textile|fabric|kapra|ladies|bridal|boutique|garment|jama cloth|dupatta/.test(text)) return 'visit_cloth_market';
  if (/mobile|electronic|computer|cellular|\bphones?\b|\bgadget/.test(text)) return 'need_mobile';
  if (kind === 'mall' || /\bmall\b|shopping (centre|center|plaza)|\bplaza\b|arcade|emporium|\bmart\b|dolmen|centaurus|giga|lucky one|\bocean\b|hyperstar|imtiaz/.test(text)) return 'visit_mall';
  if (kind === 'marketplace' || /bazaa?r|market|markaz|sunday|itwar|jumma/.test(text)) return 'visit_bazaar';
  // Parks and grounds
  if (/cricket|stadium|football|hockey|\bground\b|sports (complex|club)|\bgolf|polo|race ?(club|course)/.test(text)) return 'visit_ground';
  // Monuments and old buildings. Famous landmarks get their own photo; others get a photo of their
  // kind (a roundabout monument, a society gate, an old haveli), never a different landmark's photo.
  if (/merewether|mereweather|clock ?tower/.test(text)) return 'visit_merewether';
  if (/frere hall/.test(text)) return 'visit_frere_hall';
  if (/aeroplane|aircraft|air ?plane|\bjet\b|submarine|helicopter|\btank\b|ٹینک|kashti/.test(text)) return 'visit_display';
  if (/\bgates?\b|gatehouse|gate house|darwaza|entrance/.test(text)) return 'visit_gate';
  if (/memorial (centre|center|hospital|school|trust)/.test(text)) return null;
  if (/monument|memorial|obelisk|pillars?\b|statue|\bminar\b|yadgar|nishan-?e|teen talwar|do talwar|flag ?pole|chand (sitara|tara)|\bchowk\b|\bchok\b|chawk|chowrangi|\bsquare\b|\bmor\b/.test(text)) return 'visit_monument';
  if (/haveli|mansion|palace|\bmahal\b|baradari|baradar|\bbuilding\b|bandstand|\bhall\b|\blodge\b|library/.test(text)) return 'visit_haveli';
  if (/\bvillage\b|\bchak\b|\bgaon\b/.test(text)) return 'visit_village';
  if (/\brocks?\b|\bhills?\b|\btrail\b|\btrack\b|hiking|\bpeak\b|mountain|\bridge\b/.test(text)) return 'visit_hills';
  // Nothing says what this is (often a home or business listed as an attraction by mistake): no photo
  // at all, rather than a photo of something it isn't.
  return null;
}

function needPhoto(text: string, kind: string): PlacePhotoKey {
  // A jail, not a shop on "Jail Chowrangi".
  if ((kind === 'police' || kind === 'prison') && /\bjail\b|prison|qaid ?khana/.test(text) && !/chowrangi|chowk|\broad\b|police station|thana/.test(text)) {
    return 'need_prison';
  }
  if (kind === 'place_of_worship') {
    if (/church|cathedral|chapel|parish|\bst\.? [a-z]/.test(text)) return 'visit_church';
    // Hindu temples and Parsi fire temples (Dar-e-Meher, agiary)
    if (/mandir|\btemple\b|dar-?e-?meh?er|agiary|\bparsi\b/.test(text)) return 'visit_temple';
    if (/gurdwara|gurudwara/.test(text)) return 'visit_gurdwara';
    if (/imam ?bargah|imambargah|imambara|\bbargah\b|ashur ?khana|zainabia/.test(text)) return 'need_imambargah';
    if (/shrine|dargah|darbar|\bmazar\b|ziarat|\bastana\b|khanqa|درگاہ|دربار|مزار/.test(text)) return 'visit_shrine';
    return 'need_mosque';
  }
  if (kind === 'atm' || /\batm\b/.test(text)) return 'need_atm';
  if (kind === 'bank') return 'need_bank';
  if (kind !== 'police' && /\beye\b|optic|ophthal|lasik/.test(text)) return 'need_eye';
  if (/dental|dentist|teeth|orthodont/.test(text)) return 'need_dental';
  if (/\blab\b|laborator|diagnostic|chughtai|essa lab|excel lab|\btest(s|ing)?\b|pathology|x-?ray|radiology/.test(text)) return 'need_lab';
  if (kind === 'pharmacy' || /pharmac|chemist|medical (and |& )?(general )?store|medicose?\b|drug/.test(text)) return 'need_pharmacy';
  if (kind === 'hospital') return 'need_hospital';
  if (kind === 'clinic' || kind === 'doctors') return 'need_clinic';
  if (kind === 'fuel') return /\bcng\b/.test(text) ? 'need_cng' : 'need_fuel';
  if (kind === 'supermarket' || kind === 'convenience') return 'need_supermarket';
  if (kind === 'mobile_shop' || kind === 'mobile_phone') return 'need_mobile';
  if (kind === 'police') return 'need_police';
  if (kind === 'bus_station') return 'need_bus';
  if (kind === 'toilets') return 'need_toilet';
  return 'need_supermarket';
}

/** The sample photo for a place without a photo of its own, or null when nothing says what the place is. */
export function placePhotoKey(p: PhotoSubject): PlacePhotoKey | null {
  const text = `${p.name ?? ''} ${p.brand ?? ''}`.toLowerCase();
  const kind = (p.kind ?? '').toLowerCase();
  const cuisine = (p.cuisine ?? '').toLowerCase();
  if (p.category === 'eat') return foodPhoto(text, cuisine, kind);
  if (p.category === 'stay') return stayPhoto(text, kind);
  if (p.category === 'visit') return visitPhoto(text, kind);
  return needPhoto(text, kind);
}

/**
 * Which of `count` photos of the same type a place shows: spread across places so a list doesn't
 * repeat one picture, and the same for a place every time (it depends only on the place).
 */
export function photoVariant(seed: string, count: number): number {
  if (count <= 1) return 0;
  let h = 2166136261;
  for (let i = 0; i < seed.length; i++) h = Math.imul(h ^ seed.charCodeAt(i), 16777619);
  return (h >>> 0) % count;
}
