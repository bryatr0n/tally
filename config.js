// Supabase connection (the same project Shelf uses). Both values are designed to be public:
// row-level security means only the two Tally members can read or write Tally's tables.
window.TALLY_CONFIG = {
  supabaseUrl: 'https://okulbhuuncbbqlcutrcn.supabase.co',
  supabaseKey: 'sb_publishable_vrduMjn7sl_yplJsLjOXQg_vtEeUEZ4',
  // Push notifications: the VAPID public key (its private half lives only in Supabase's function secrets).
  vapidPublicKey: 'BBM4EKAhLqYQZu-dKFM0Hlc27r_QM2Eb9Z9vinQiK-9-hNhsb5p3NSlDGFY33L37IapVOoziDexVQfv6Z9Oloc8',
};
