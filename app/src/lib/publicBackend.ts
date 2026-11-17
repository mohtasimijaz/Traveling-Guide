// The Supabase project the app talks to. Both values are public by design: the anon key only lets
// the app in, and the database's row-level security decides what anyone may read or change.
// They live in code so that every build and every over-the-air update always contains them (an
// update packaged without them would leave phones without the database). app/.env can override
// them, e.g. to point a test build at another project.
export const PUBLIC_SUPABASE_URL = 'https://optgenkvfyfdimvafmir.supabase.co';
export const PUBLIC_SUPABASE_ANON_KEY =
  'eyJhbGciOiJIUzI1NiIsInR5cCI6IkpXVCJ9.eyJpc3MiOiJzdXBhYmFzZSIsInJlZiI6Im9wdGdlbmt2ZnlmZGltdmFmbWlyIiwicm9sZSI6ImFub24iLCJpYXQiOjE3OTMwODI0OTcsImV4cCI6MjEwODY1ODQ5N30.VrsRL6r96h404GS2LNMZE0M9GztsHpAJGwYflOSp8EU';
