import AsyncStorage from '@react-native-async-storage/async-storage';
import { config } from '@/lib/config';
import { getSupabase } from './supabase';
import { PlacesService } from './placesService';

export const placesService = new PlacesService({
  getSupabase,
  storage: AsyncStorage,
  overpassEndpoints: config.overpassEndpoints,
  photonUrl: config.photonUrl,
});
