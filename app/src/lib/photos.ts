// Photos shown instead of drawings: generic pictures for places that have no photo yet, the Home
// collections and the welcome screen. All are openly licensed (CC0, CC BY or CC BY-SA) and credited
// on the Photo credits screen, as their licences require. Generated from the photo picker; see
// assets/photos. Places with a real photo of their own always show that instead.
import type { Category } from './types';

export const PHOTOS = {
  eat_restaurant: require('../../assets/photos/eat_restaurant.webp'),
  eat_cafe: require('../../assets/photos/eat_cafe.webp'),
  eat_fast_food: require('../../assets/photos/eat_fast_food.webp'),
  eat_bakery: require('../../assets/photos/eat_bakery.webp'),
  eat_ice_cream: require('../../assets/photos/eat_ice_cream.webp'),
  stay_hotel: require('../../assets/photos/stay_hotel.webp'),
  visit_landmark: require('../../assets/photos/visit_landmark.webp'),
  visit_beach: require('../../assets/photos/visit_beach.webp'),
  visit_park: require('../../assets/photos/visit_park.webp'),
  visit_viewpoint: require('../../assets/photos/visit_viewpoint.webp'),
  visit_mall: require('../../assets/photos/visit_mall.webp'),
  visit_museum: require('../../assets/photos/visit_museum.webp'),
  visit_market: require('../../assets/photos/visit_market.webp'),
  need_pharmacy: require('../../assets/photos/need_pharmacy.webp'),
  need_hospital: require('../../assets/photos/need_hospital.webp'),
  need_atm: require('../../assets/photos/need_atm.webp'),
  need_mosque: require('../../assets/photos/need_mosque.webp'),
  need_fuel: require('../../assets/photos/need_fuel.webp'),
  need_supermarket: require('../../assets/photos/need_supermarket.webp'),
  col_food_karachi: require('../../assets/photos/col_food_karachi.webp'),
  col_beaches: require('../../assets/photos/col_beaches.webp'),
  col_heritage_karachi: require('../../assets/photos/col_heritage_karachi.webp'),
  col_malls_karachi: require('../../assets/photos/col_malls_karachi.webp'),
  col_food_twin: require('../../assets/photos/col_food_twin.webp'),
  col_landmarks_twin: require('../../assets/photos/col_landmarks_twin.webp'),
  col_nature_twin: require('../../assets/photos/col_nature_twin.webp'),
  col_markets_twin: require('../../assets/photos/col_markets_twin.webp'),
  col_food_nearby: require('../../assets/photos/col_food_nearby.webp'),
  col_heritage_nearby: require('../../assets/photos/col_heritage_nearby.webp'),
  col_parks_nearby: require('../../assets/photos/col_parks_nearby.webp'),
  col_markets_nearby: require('../../assets/photos/col_markets_nearby.webp'),
  welcome: require('../../assets/photos/welcome.webp'),
} as const;

export type PhotoKey = keyof typeof PHOTOS;

export interface PhotoCredit {
  file: PhotoKey;
  title: string;
  creator: string;
  license: string;
  licenseUrl: string;
  source: string;
}

export const PHOTO_CREDITS: PhotoCredit[] = [
  { file: 'eat_restaurant', title: "'Hyderabadi Dum Biryani'", creator: "Mahi Tatavarty", license: 'CC BY-SA 4.0', licenseUrl: "https://creativecommons.org/licenses/by-sa/4.0/", source: "https://commons.wikimedia.org/w/index.php?curid=103571600" },
  { file: 'eat_cafe', title: "Two small clay cups filled with freshly prepared, frothy milk tea (chai), placed on a round black tray. ☕", creator: "ritika000", license: 'CC0 1.0', licenseUrl: "https://creativecommons.org/publicdomain/zero/1.0/", source: "https://wordpress.org/photos/photo/2566aeb20b/" },
  { file: 'eat_fast_food', title: "Burger & Fries", creator: "rawpixel", license: 'CC0 1.0', licenseUrl: "https://creativecommons.org/publicdomain/zero/1.0/", source: "https://www.rawpixel.com/image/5968216/burger-fries" },
  { file: 'eat_bakery', title: "Bread pastries display bakery", creator: "rawpixel", license: 'CC0 1.0', licenseUrl: "https://creativecommons.org/publicdomain/zero/1.0/", source: "https://www.rawpixel.com/image/3337359/free-photo-image-restaurant-buffet-cafeteria" },
  { file: 'eat_ice_cream', title: "Ice Cream Cone", creator: "rawpixel", license: 'CC0 1.0', licenseUrl: "https://creativecommons.org/publicdomain/zero/1.0/", source: "https://www.rawpixel.com/image/5970006/ice-cream-cone" },
  { file: 'stay_hotel', title: "Staybridge Suites Hotel Room Bed - Eau Claire, Wisconsin (48651011701)", creator: "Tony Webster from United States", license: 'CC BY 2.0', licenseUrl: "https://creativecommons.org/licenses/by/2.0/", source: "https://commons.wikimedia.org/w/index.php?curid=130307248" },
  { file: 'visit_landmark', title: "Nighttime Badshahi Mosque", creator: "Saad Faisal", license: 'CC BY-SA 4.0', licenseUrl: "https://creativecommons.org/licenses/by-sa/4.0/", source: "https://commons.wikimedia.org/w/index.php?curid=62198439" },
  { file: 'visit_beach', title: "Seaview (Clifton Beach) Karachi", creator: "M.irfan44", license: 'CC BY-SA 4.0', licenseUrl: "https://creativecommons.org/licenses/by-sa/4.0/", source: "https://commons.wikimedia.org/w/index.php?curid=43347956" },
  { file: 'visit_park', title: "Lake View Park, Islamabad 2018-04-09 - 1", creator: "XnShAnoo", license: 'CC BY-SA 4.0', licenseUrl: "https://creativecommons.org/licenses/by-sa/4.0/", source: "https://commons.wikimedia.org/w/index.php?curid=68782513" },
  { file: 'visit_viewpoint', title: "Aerial View of Islamabad from Daman-e-Koh Park", creator: "Azam Ishaque", license: 'CC BY-SA 3.0', licenseUrl: "https://creativecommons.org/licenses/by-sa/3.0/", source: "https://commons.wikimedia.org/w/index.php?curid=4216807" },
  { file: 'visit_mall', title: "Manufaktura shopping mall interior", creator: "Michał Węzowski", license: 'CC BY-SA 4.0', licenseUrl: "https://creativecommons.org/licenses/by-sa/4.0/", source: "https://commons.wikimedia.org/w/index.php?curid=132062281" },
  { file: 'visit_museum', title: "Islamabad Lok Virsa Museum exterior 09", creator: "Ymblanter", license: 'CC BY-SA 4.0', licenseUrl: "https://creativecommons.org/licenses/by-sa/4.0/", source: "https://commons.wikimedia.org/w/index.php?curid=141334996" },
  { file: 'visit_market', title: "Qissa Khwani Bazaar, Peshawar, Pakistan - panoramio - franek2 (2)", creator: "franek2", license: 'CC BY-SA 3.0', licenseUrl: "https://creativecommons.org/licenses/by-sa/3.0/", source: "https://commons.wikimedia.org/w/index.php?curid=52575132" },
  { file: 'need_pharmacy', title: "Empty shelves in one pharmacy in Suzhou-20220214", creator: "Shwangtianyuan", license: 'CC BY-SA 4.0', licenseUrl: "https://creativecommons.org/licenses/by-sa/4.0/", source: "https://commons.wikimedia.org/w/index.php?curid=115302065" },
  { file: 'need_hospital', title: "CMC Hospital building", creator: "Benison P Baby", license: 'CC BY-SA 4.0', licenseUrl: "https://creativecommons.org/licenses/by-sa/4.0/", source: "https://commons.wikimedia.org/w/index.php?curid=134408671" },
  { file: 'need_atm', title: "HK Hung Hom MTR Station ATM machine Feb-2013", creator: "Wyeillumaz", license: 'CC BY-SA 3.0', licenseUrl: "https://creativecommons.org/licenses/by-sa/3.0/", source: "https://commons.wikimedia.org/w/index.php?curid=24448310" },
  { file: 'need_mosque', title: "Mosque in DHA, Karachi", creator: "Saki", license: 'CC BY-SA 3.0', licenseUrl: "https://creativecommons.org/licenses/by-sa/3.0/", source: "https://commons.wikimedia.org/w/index.php?curid=11059705" },
  { file: 'need_fuel', title: "Parit Sulong - Petronas Petrol Station 1", creator: "Wiki Farazi", license: 'CC0 1.0', licenseUrl: "https://creativecommons.org/publicdomain/zero/1.0/deed.en", source: "https://commons.wikimedia.org/w/index.php?curid=112529743" },
  { file: 'need_supermarket', title: "A supermarket aisle with shelves filled with various dairy products, including packaged cheeses, yogurts, and drinks. Bottles of juice and other beverages are also visible on the lower shelves. The aisle is well-lit, showcasing a wide array of colorful products.", creator: "Nilo Velez", license: 'CC0 1.0', licenseUrl: "https://creativecommons.org/publicdomain/zero/1.0/", source: "https://wordpress.org/photos/photo/259678bae9/" },
  { file: 'col_food_karachi', title: "File:Port Grand 01.JPG", creator: "Nomi887", license: 'CC BY-SA 3.0', licenseUrl: "https://creativecommons.org/licenses/by-sa/3.0/", source: "https://commons.wikimedia.org/w/index.php?curid=32201471" },
  { file: 'col_beaches', title: "Clifton Beach, Karachi - Pakistan", creator: "Nomi887", license: 'CC BY-SA 4.0', licenseUrl: "https://creativecommons.org/licenses/by-sa/4.0/", source: "https://commons.wikimedia.org/w/index.php?curid=79196873" },
  { file: 'col_heritage_karachi', title: "Mazar e Quaid", creator: "Mhtoori", license: 'CC BY-SA 4.0', licenseUrl: "https://creativecommons.org/licenses/by-sa/4.0/", source: "https://commons.wikimedia.org/w/index.php?curid=72729409" },
  { file: 'col_malls_karachi', title: "Empress Market, Karachi", creator: "Furqanlw", license: 'CC BY-SA 4.0', licenseUrl: "https://creativecommons.org/licenses/by-sa/4.0/", source: "https://commons.wikimedia.org/w/index.php?curid=51295660" },
  { file: 'col_food_twin', title: "Monal Restuarant, Peer Suhawa", creator: "Madihasalam", license: 'CC BY-SA 4.0', licenseUrl: "https://creativecommons.org/licenses/by-sa/4.0/", source: "https://commons.wikimedia.org/w/index.php?curid=58480497" },
  { file: 'col_landmarks_twin', title: "Ali Mujtaba WLM2015 FAISAL MOSQUE m 10", creator: "Ali Mujtaba", license: 'CC BY-SA 4.0', licenseUrl: "https://creativecommons.org/licenses/by-sa/4.0/", source: "https://commons.wikimedia.org/w/index.php?curid=42809428" },
  { file: 'col_nature_twin', title: "Margalla Hills, Islamabad", creator: "ZILL NIAZI", license: 'CC BY-SA 4.0', licenseUrl: "https://creativecommons.org/licenses/by-sa/4.0/", source: "https://commons.wikimedia.org/w/index.php?curid=59248786" },
  { file: 'col_markets_twin', title: "Faisal Mosque in the background of Centaurus Mall", creator: "Ahmed Iftikhar Sarmad", license: 'CC BY-SA 4.0', licenseUrl: "https://creativecommons.org/licenses/by-sa/4.0/", source: "https://commons.wikimedia.org/w/index.php?curid=43674694" },
  { file: 'col_food_nearby', title: "Food Street, Lahore - panoramio", creator: "Raki_Man", license: 'CC BY 3.0', licenseUrl: "https://creativecommons.org/licenses/by/3.0/", source: "https://commons.wikimedia.org/w/index.php?curid=36509519" },
  { file: 'col_heritage_nearby', title: "Badshahi Mosque front picture", creator: "Romero Maia", license: 'CC BY-SA 4.0', licenseUrl: "https://creativecommons.org/licenses/by-sa/4.0/", source: "https://commons.wikimedia.org/w/index.php?curid=73085352" },
  { file: 'col_parks_nearby', title: "Lake View Park, Islamabad 2018-04-09 - 1", creator: "XnShAnoo", license: 'CC BY-SA 4.0', licenseUrl: "https://creativecommons.org/licenses/by-sa/4.0/", source: "https://commons.wikimedia.org/w/index.php?curid=68782513" },
  { file: 'col_markets_nearby', title: "Qissa Khwani Bazaar, Peshawar, Pakistan - panoramio - franek2 (2)", creator: "franek2", license: 'CC BY-SA 3.0', licenseUrl: "https://creativecommons.org/licenses/by-sa/3.0/", source: "https://commons.wikimedia.org/w/index.php?curid=52575132" },
  { file: 'welcome', title: "Faisal Mosque by M Ali Mir", creator: "Thealimir", license: 'CC BY-SA 3.0', licenseUrl: "https://creativecommons.org/licenses/by-sa/3.0/", source: "https://commons.wikimedia.org/w/index.php?curid=35187003" },
];

const EAT: Record<string, PhotoKey> = { cafe: 'eat_cafe', fast_food: 'eat_fast_food', food_court: 'eat_fast_food', bakery: 'eat_bakery', ice_cream: 'eat_ice_cream' };
const VISIT: Record<string, PhotoKey> = {
  beach: 'visit_beach',
  park: 'visit_park',
  garden: 'visit_park',
  zoo: 'visit_park',
  theme_park: 'visit_park',
  viewpoint: 'visit_viewpoint',
  mall: 'visit_mall',
  department_store: 'visit_mall',
  marketplace: 'visit_market',
  museum: 'visit_museum',
  gallery: 'visit_museum',
};
const NEED: Record<string, PhotoKey> = {
  atm: 'need_atm',
  bank: 'need_atm',
  pharmacy: 'need_pharmacy',
  chemist: 'need_pharmacy',
  hospital: 'need_hospital',
  clinic: 'need_hospital',
  doctors: 'need_hospital',
  place_of_worship: 'need_mosque',
  mosque: 'need_mosque',
  fuel: 'need_fuel',
  supermarket: 'need_supermarket',
  convenience: 'need_supermarket',
  mobile_phone: 'need_supermarket',
  mobile_shop: 'need_supermarket',
};

/** The sample photo for a place without a photo of its own, by what kind of place it is. */
export function placePhotoKey(category: Category, kind?: string): PhotoKey {
  const k = kind ?? '';
  if (category === 'eat') return EAT[k] ?? 'eat_restaurant';
  if (category === 'stay') return 'stay_hotel';
  if (category === 'visit') return VISIT[k] ?? 'visit_landmark';
  return NEED[k] ?? 'visit_market';
}

const COLLECTIONS: Record<string, PhotoKey> = {
  food_streets: 'col_food_karachi',
  beaches: 'col_beaches',
  heritage: 'col_heritage_karachi',
  malls: 'col_malls_karachi',
  twin_food: 'col_food_twin',
  twin_landmarks: 'col_landmarks_twin',
  twin_nature: 'col_nature_twin',
  twin_markets: 'col_markets_twin',
  nearby_food: 'col_food_nearby',
  nearby_heritage: 'col_heritage_nearby',
  nearby_parks: 'col_parks_nearby',
  nearby_markets: 'col_markets_nearby',
};

/**
 * The photo for a Home collection. Collections of cities added later (from the database) get a
 * matching general photo from what they search for.
 */
export function collectionPhotoKey(c: { key: string; query: string; category: Category }): PhotoKey {
  if (COLLECTIONS[c.key]) return COLLECTIONS[c.key];
  const q = c.query.toLowerCase();
  if (c.category === 'eat' || /food/.test(q)) return 'col_food_nearby';
  if (/beach|sea/.test(q)) return 'col_beaches';
  if (/park|hill|nature|lake/.test(q)) return 'col_parks_nearby';
  if (/mall|bazaar|market|shop/.test(q)) return 'col_markets_nearby';
  return 'col_heritage_nearby';
}
