/**
 * Katalog Game & Kebutuhan Digital untuk Storefront Buyer
 * dan Konfigurasi Format customer_no Digiflazz
 */
const GAMES_CATALOG = [
  {
    id: 'mobile-legends',
    name: 'Mobile Legends: Bang Bang',
    shortName: 'Mobile Legends',
    publisher: 'Moonton',
    category: 'MOBA',
    badge: 'Terlaris',
    accent: '#3b82f6',
    icon: 'ML',
    brandKeywords: ['MOBILE LEGENDS', 'MOBILELEGEND', 'MLBB'],
    needsServer: true,
    serverType: 'input',
    idLabel: 'User ID',
    serverLabel: 'Zone / Server ID',
    idPlaceholder: 'Contoh: 123456789',
    serverPlaceholder: 'Contoh: 2134',
    helperText: 'Masukkan User ID dan Zone ID (tanpa tanda kurung). Contoh: 123456789 & 2134.',
    customerNoFormat: 'concat', // userId + zoneId
    defaultCheckSku: 'mlcekk',
  },
  {
    id: 'free-fire',
    name: 'Free Fire',
    shortName: 'Free Fire',
    publisher: 'Garena',
    category: 'Battle Royale',
    badge: 'Populer',
    accent: '#f97316',
    icon: 'FF',
    brandKeywords: ['FREE FIRE', 'FREEFIRE', 'FF'],
    needsServer: false,
    serverType: 'none',
    idLabel: 'Player ID',
    serverLabel: '',
    idPlaceholder: 'Contoh: 1234567890',
    serverPlaceholder: '',
    helperText: 'Temukan Player ID di profil akun Free Fire Anda.',
    customerNoFormat: 'id_only',
    defaultCheckSku: 'ffcekk',
  },
  {
    id: 'pubg-mobile',
    name: 'PUBG Mobile',
    shortName: 'PUBG Mobile',
    publisher: 'Tencent Games',
    category: 'Battle Royale',
    badge: 'Populer',
    accent: '#eab308',
    icon: 'PUBG',
    brandKeywords: ['PUBG MOBILE', 'PUBGM', 'PUBG'],
    needsServer: false,
    serverType: 'none',
    idLabel: 'Character ID',
    serverLabel: '',
    idPlaceholder: 'Contoh: 5123456789',
    serverPlaceholder: '',
    helperText: 'Masukkan Character ID yang tertera di profil PUBG Mobile.',
    customerNoFormat: 'id_only',
    defaultCheckSku: 'pubgcekk',
  },
  {
    id: 'genshin-impact',
    name: 'Genshin Impact',
    shortName: 'Genshin Impact',
    publisher: 'HoYoverse',
    category: 'RPG',
    badge: 'Top',
    accent: '#8b5cf6',
    icon: 'GI',
    brandKeywords: ['GENSHIN IMPACT', 'GENSHIN'],
    needsServer: true,
    serverType: 'select',
    serverOptions: [
      { value: 'os_asia', label: 'Asia (os_asia)' },
      { value: 'os_usa', label: 'America (os_usa)' },
      { value: 'os_euro', label: 'Europe (os_euro)' },
      { value: 'os_cht', label: 'TW, HK, MO (os_cht)' },
    ],
    idLabel: 'UID',
    serverLabel: 'Server',
    idPlaceholder: 'Contoh: 801234567',
    serverPlaceholder: 'Pilih Server',
    helperText: 'Masukkan UID (9 digit) dan pilih Server sesuai akun HoYoverse Anda.',
    customerNoFormat: 'pipe_server_first', // server|userId
    defaultCheckSku: 'genshincek',
  },
  {
    id: 'valorant',
    name: 'VALORANT',
    shortName: 'Valorant',
    publisher: 'Riot Games',
    category: 'FPS',
    badge: 'PC',
    accent: '#ef4444',
    icon: 'VAL',
    brandKeywords: ['VALORANT'],
    needsServer: false,
    serverType: 'none',
    idLabel: 'Riot ID (Username#TAG)',
    serverLabel: '',
    idPlaceholder: 'Contoh: PlayerOne#SEA1',
    serverPlaceholder: '',
    helperText: 'Masukkan Riot ID lengkap dengan tanda # dan TAG.',
    customerNoFormat: 'id_only',
    defaultCheckSku: 'valcekk',
  },
  {
    id: 'honor-of-kings',
    name: 'Honor of Kings',
    shortName: 'Honor of Kings',
    publisher: 'Level Infinite',
    category: 'MOBA',
    badge: 'Baru',
    accent: '#06b6d4',
    icon: 'HOK',
    brandKeywords: ['HONOR OF KINGS', 'HOK'],
    needsServer: false,
    serverType: 'none',
    idLabel: 'Player ID / UID',
    serverLabel: '',
    idPlaceholder: 'Contoh: 1234567890123456',
    serverPlaceholder: '',
    helperText: 'Masukkan Player ID dari menu Profil > Pengaturan akun Honor of Kings.',
    customerNoFormat: 'id_only',
    defaultCheckSku: 'hokcekk',
  },
  {
    id: 'call-of-duty',
    name: 'Call of Duty Mobile',
    shortName: 'COD Mobile',
    publisher: 'Garena / Activision',
    category: 'FPS',
    badge: '',
    accent: '#10b981',
    icon: 'CODM',
    brandKeywords: ['CALL OF DUTY', 'COD MOBILE', 'CODM'],
    needsServer: false,
    serverType: 'none',
    idLabel: 'OpenID',
    serverLabel: '',
    idPlaceholder: 'Contoh: 1234567890123456',
    serverPlaceholder: '',
    helperText: 'Temukan OpenID di Pengaturan > Lainnya pada game COD Mobile.',
    customerNoFormat: 'id_only',
    defaultCheckSku: 'codmcekk',
  },
  {
    id: 'honkai-star-rail',
    name: 'Honkai: Star Rail',
    shortName: 'Star Rail',
    publisher: 'HoYoverse',
    category: 'RPG',
    badge: '',
    accent: '#6366f1',
    icon: 'HSR',
    brandKeywords: ['HONKAI STAR RAIL', 'STAR RAIL', 'HSR'],
    needsServer: true,
    serverType: 'select',
    serverOptions: [
      { value: 'prod_official_asia', label: 'Asia' },
      { value: 'prod_official_usa', label: 'America' },
      { value: 'prod_official_eur', label: 'Europe' },
      { value: 'prod_official_cht', label: 'TW, HK, MO' },
    ],
    idLabel: 'UID',
    serverLabel: 'Server',
    idPlaceholder: 'Contoh: 801234567',
    serverPlaceholder: 'Pilih Server',
    helperText: 'Masukkan UID dan pilih Server Honkai: Star Rail Anda.',
    customerNoFormat: 'pipe_server_first',
    defaultCheckSku: 'hsrcekk',
  },
  {
    id: 'arena-of-valor',
    name: 'Arena of Valor',
    shortName: 'AOV',
    publisher: 'Garena',
    category: 'MOBA',
    badge: '',
    accent: '#14b8a6',
    icon: 'AOV',
    brandKeywords: ['ARENA OF VALOR', 'AOV'],
    needsServer: false,
    serverType: 'none',
    idLabel: 'User ID',
    serverLabel: '',
    idPlaceholder: 'Contoh: 123456789012345',
    serverPlaceholder: '',
    helperText: 'Masukkan User ID akun Arena of Valor Anda.',
    customerNoFormat: 'id_only',
    defaultCheckSku: 'aovcekk',
  },
  {
    id: 'wild-rift',
    name: 'League of Legends: Wild Rift',
    shortName: 'Wild Rift',
    publisher: 'Riot Games',
    category: 'MOBA',
    badge: '',
    accent: '#0ea5e9',
    icon: 'WR',
    brandKeywords: ['WILD RIFT', 'LEAGUE OF LEGENDS'],
    needsServer: false,
    serverType: 'none',
    idLabel: 'Riot ID (Username#TAG)',
    serverLabel: '',
    idPlaceholder: 'Contoh: Summoner#ID1',
    serverPlaceholder: '',
    helperText: 'Masukkan Riot ID beserta tag region.',
    customerNoFormat: 'id_only',
    defaultCheckSku: 'wrcekk',
  },
  {
    id: 'roblox',
    name: 'Roblox',
    shortName: 'Roblox',
    publisher: 'Roblox Corp',
    category: 'Voucher & Lainnya',
    badge: 'Populer',
    accent: '#64748b',
    icon: 'RBLX',
    brandKeywords: ['ROBLOX'],
    needsServer: false,
    serverType: 'none',
    idLabel: 'Username / No. HP',
    serverLabel: '',
    idPlaceholder: 'Contoh: RobloxPlayer123',
    serverPlaceholder: '',
    helperText: 'Masukkan Username Roblox atau nomor tujuan sesuai produk voucher.',
    customerNoFormat: 'id_only',
    defaultCheckSku: 'rblxcekk',
  },
  {
    id: 'steam-wallet',
    name: 'Steam Wallet (IDR)',
    shortName: 'Steam Wallet',
    publisher: 'Valve',
    category: 'Voucher & Lainnya',
    badge: 'Voucher',
    accent: '#475569',
    icon: 'STM',
    brandKeywords: ['STEAM'],
    needsServer: false,
    serverType: 'none',
    idLabel: 'No. HP / Email Penerima',
    serverLabel: '',
    idPlaceholder: 'Contoh: 081234567890',
    serverPlaceholder: '',
    helperText: 'Kode voucher Steam Wallet akan dikirim ke riwayat transaksi (SN).',
    customerNoFormat: 'id_only',
    defaultCheckSku: '',
  },
  {
    id: 'google-play',
    name: 'Voucher Google Play (IDR)',
    shortName: 'Google Play',
    publisher: 'Google',
    category: 'Voucher & Lainnya',
    badge: 'Voucher',
    accent: '#22c55e',
    icon: 'GPLAY',
    brandKeywords: ['GOOGLE PLAY'],
    needsServer: false,
    serverType: 'none',
    idLabel: 'No. HP / ID Pelanggan',
    serverLabel: '',
    idPlaceholder: 'Contoh: 081234567890',
    serverPlaceholder: '',
    helperText: 'Kode redeem Google Play akan tampil di SN setelah transaksi sukses.',
    customerNoFormat: 'id_only',
    defaultCheckSku: '',
  },
  {
    id: 'pulsa-data',
    name: 'Pulsa & Paket Data',
    shortName: 'Pulsa & Data',
    publisher: 'Semua Operator',
    category: 'Voucher & Lainnya',
    badge: 'PPOB',
    accent: '#ec4899',
    icon: 'HP',
    brandKeywords: ['TELKOMSEL', 'INDOSAT', 'XL', 'AXIS', 'TRI', 'SMARTFREN', 'BY.U'],
    needsServer: false,
    serverType: 'none',
    idLabel: 'Nomor HP Tujuan',
    serverLabel: '',
    idPlaceholder: 'Contoh: 081234567890',
    serverPlaceholder: '',
    helperText: 'Masukkan nomor HP aktif yang akan diisi pulsa atau paket data.',
    customerNoFormat: 'id_only',
    defaultCheckSku: '',
  },
];

function formatCustomerNo(format, userId, zoneId) {
  const u = String(userId || '').trim();
  const z = String(zoneId || '').trim();
  if (!z) return u;
  switch (format) {
    case 'concat':
      return `${u}${z}`;
    case 'pipe':
      return `${u}|${z}`;
    case 'pipe_server_first':
      return `${z}|${u}`;
    case 'paren':
      return `${u}(${z})`;
    case 'underscore':
      return `${u}_${z}`;
    case 'dash':
      return `${u}-${z}`;
    case 'id_only':
    default:
      return u;
  }
}

function isCheckNicknameProduct(product) {
  const name = String(product?.product_name || '').toLowerCase();
  const sku = String(product?.buyer_sku_code || '').toLowerCase();
  const type = String(product?.type || '').toLowerCase();
  return (
    name.includes('cek') ||
    name.includes('nickname') ||
    name.includes('username') ||
    name.includes('validasi') ||
    sku.includes('cek') ||
    type.includes('cek')
  );
}

function matchProductToGame(product, game) {
  const brand = String(product?.brand || '').toUpperCase();
  const name = String(product?.product_name || '').toUpperCase();
  return game.brandKeywords.some(
    (kw) => brand.includes(kw) || name.includes(kw)
  );
}

module.exports = {
  GAMES_CATALOG,
  formatCustomerNo,
  isCheckNicknameProduct,
  matchProductToGame,
};
