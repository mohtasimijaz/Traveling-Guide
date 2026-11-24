import AsyncStorage from '@react-native-async-storage/async-storage';
import { config } from '@/lib/config';
import { regionFor } from '@/lib/regions';
import { googlePlaces } from './googlePlaces';
import { getSupabase } from './supabase';
import { PlacesService } from './placesService';

export const placesService = new PlacesService({
  getSupabase,
  storage: AsyncStorage,
  overpassEndpoints: config.overpassEndpoints,
  photonUrl: config.photonUrl,
  // Fills gaps where our own data is thin; off until the server function and key are set up.
  google: googlePlaces,
  // Our cities are fully in the database, so an empty answer there is final.
  covered: (p) => regionFor(p) !== null,
});
