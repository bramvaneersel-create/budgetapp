/* Offline lijst met banken en beleggingsplatforms voor het aanvullen bij het invoeren van rekeningen.
   nl: actief in Nederland · eu: overige Europese banken (met land). */
window.BANKS = {
  nl: [
    'ABN AMRO', 'ING', 'Rabobank', 'ASN Bank', 'SNS', 'RegioBank', 'de Volksbank', 'Triodos Bank', 'Knab', 'bunq',
    'Revolut', 'N26', 'Trade Republic', 'Van Lanschot Kempen', 'NIBC Direct', 'Lloyds Bank', 'Openbank', 'Santander Consumer Finance',
    'Achmea Bank', 'Argenta', 'Nationale-Nederlanden Bank', 'Centraal Beheer', 'Aegon Bank', 'LeasePlan Bank', 'Raisin',
    'Credit Europe Bank', 'Garanti BBVA', 'BinckBank', 'DEGIRO', 'Saxo Bank', 'Meesman', 'Brand New Day', 'Lightyear',
    'Scalable Capital', 'BUX', 'Bitvavo', 'Peaks', 'Bux Zero', 'Flatex', 'Interactive Brokers', 'eToro', 'Freedom24',
    'Mollie', 'Wise', 'PayPal', 'Monzo', 'Yapily', 'Handelsbanken', 'Deutsche Bank', 'BNP Paribas', 'Citibank',
    'Rabo Wereldsparen', 'Triodos Fondsen', 'ASN Impact Investors', 'Nationale-Nederlanden Beleggen', 'ABN AMRO Zelf Beleggen',
    'ING Zelf Beleggen', 'Rabobank Beleggen', 'Coinbase', 'Kraken', 'Anycoin Direct', 'Bitonic', 'Moneyou', 'Yieldstreet',
    'Lanschot Beleggen', 'Robeco', 'Northern Trust', 'Vanguard', 'iShares (BlackRock)', 'Spaargeld.nl', 'Hollandsche Bank'
  ],
  eu: [
    // Duitsland
    'Deutsche Bank (DE)', 'Commerzbank (DE)', 'DKB (DE)', 'Comdirect (DE)', 'Sparkasse (DE)', 'Volksbank Raiffeisenbank (DE)', 'Postbank (DE)',
    'HypoVereinsbank (DE)', 'Consorsbank (DE)', 'ING Deutschland (DE)', 'Targobank (DE)', 'Santander Deutschland (DE)', 'C24 Bank (DE)',
    'Tomorrow Bank (DE)', 'Vivid Money (DE)', 'Solaris (DE)', 'Scalable Capital (DE)', 'Trade Republic (DE)', 'N26 (DE)', 'GLS Bank (DE)',
    // België
    'BNP Paribas Fortis (BE)', 'KBC (BE)', 'Belfius (BE)', 'ING België (BE)', 'Argenta (BE)', 'Crelan (BE)', 'AXA Bank (BE)', 'Beobank (BE)',
    'Keytrade Bank (BE)', 'bpost bank (BE)', 'Hello bank! (BE)', 'vdk bank (BE)', 'CBC (BE)', 'Triodos België (BE)', 'Bolero (BE)',
    // Luxemburg
    'BGL BNP Paribas (LU)', 'Spuerkeess (LU)', 'Banque Internationale à Luxembourg (LU)', 'Banque Raiffeisen (LU)', 'ING Luxembourg (LU)',
    // Frankrijk
    'BNP Paribas (FR)', 'Crédit Agricole (FR)', 'Société Générale (FR)', 'LCL (FR)', 'Crédit Mutuel (FR)', 'CIC (FR)', 'La Banque Postale (FR)',
    'Caisse d\'Epargne (FR)', 'Banque Populaire (FR)', 'Boursorama (FR)', 'Hello bank! (FR)', 'Fortuneo (FR)', 'Monabanq (FR)', 'Qonto (FR)',
    'Shine (FR)', 'Ma French Bank (FR)', 'HSBC France (FR)', 'BforBank (FR)', 'Nickel (FR)', 'Lydia Sumeria (FR)',
    // Verenigd Koninkrijk & Ierland
    'Barclays (UK)', 'HSBC UK (UK)', 'Lloyds Bank (UK)', 'NatWest (UK)', 'Santander UK (UK)', 'Nationwide (UK)', 'Halifax (UK)', 'TSB (UK)',
    'Monzo (UK)', 'Starling Bank (UK)', 'Revolut (UK)', 'Metro Bank (UK)', 'Chase UK (UK)', 'First Direct (UK)', 'Virgin Money (UK)',
    'Bank of Scotland (UK)', 'Royal Bank of Scotland (UK)', 'Co-operative Bank (UK)', 'Hargreaves Lansdown (UK)', 'Trading 212 (UK)',
    'AIB (IE)', 'Bank of Ireland (IE)', 'PTSB (IE)',
    // Spanje & Portugal
    'Banco Santander (ES)', 'BBVA (ES)', 'CaixaBank (ES)', 'Banco Sabadell (ES)', 'Bankinter (ES)', 'Unicaja (ES)', 'ING España (ES)',
    'Openbank (ES)', 'Abanca (ES)', 'Kutxabank (ES)', 'Ibercaja (ES)', 'Cajamar (ES)', 'EVO Banco (ES)', 'MyInvestor (ES)',
    'Caixa Geral de Depósitos (PT)', 'Millennium bcp (PT)', 'Novo Banco (PT)', 'Santander Totta (PT)', 'BPI (PT)', 'ActivoBank (PT)', 'Moey! (PT)',
    // Italië
    'Intesa Sanpaolo (IT)', 'UniCredit (IT)', 'Banco BPM (IT)', 'BPER Banca (IT)', 'Monte dei Paschi di Siena (IT)', 'Crédit Agricole Italia (IT)',
    'FinecoBank (IT)', 'Mediolanum (IT)', 'BancoPosta (IT)', 'ING Italia (IT)', 'Banca Sella (IT)', 'Hype (IT)', 'illimity (IT)', 'Widiba (IT)',
    // Zwitserland & Oostenrijk
    'UBS (CH)', 'PostFinance (CH)', 'Raiffeisen Schweiz (CH)', 'Zürcher Kantonalbank (CH)', 'Neon (CH)', 'Yuh (CH)', 'Swissquote (CH)',
    'Erste Bank (AT)', 'Bank Austria (AT)', 'Raiffeisen Bank (AT)', 'BAWAG P.S.K. (AT)', 'Easybank (AT)', 'Oberbank (AT)', 'Dadat Bank (AT)',
    // Scandinavië & Finland
    'Nordea (SE)', 'SEB (SE)', 'Swedbank (SE)', 'Handelsbanken (SE)', 'Danske Bank (DK)', 'Nykredit (DK)', 'Jyske Bank (DK)', 'Lunar (DK)',
    'Saxo Bank (DK)', 'DNB (NO)', 'SpareBank 1 (NO)', 'Sbanken (NO)', 'Nordnet (SE)', 'Avanza (SE)', 'Klarna (SE)', 'OP Financial Group (FI)',
    'Nordea Finland (FI)', 'S-Bank (FI)', 'Aktia (FI)', 'Holvi (FI)', 'Landsbankinn (IS)', 'Arion banki (IS)', 'Íslandsbanki (IS)',
    // Centraal- en Oost-Europa
    'PKO Bank Polski (PL)', 'Bank Pekao (PL)', 'mBank (PL)', 'ING Bank Śląski (PL)', 'Santander Bank Polska (PL)', 'Millennium Bank (PL)',
    'Česká spořitelna (CZ)', 'ČSOB (CZ)', 'Komerční banka (CZ)', 'Fio banka (CZ)', 'Air Bank (CZ)', 'Tatra banka (SK)', 'Slovenská sporiteľňa (SK)',
    'OTP Bank (HU)', 'K&H Bank (HU)', 'Raiffeisen Bank (HU)', 'Banca Transilvania (RO)', 'BCR (RO)', 'BRD (RO)', 'UniCredit Bulbank (BG)',
    'DSK Bank (BG)', 'Zagrebačka banka (HR)', 'Privredna banka Zagreb (HR)', 'NLB (SI)', 'Swedbank Estonia (EE)', 'LHV (EE)',
    'Swedbank Latvia (LV)', 'Citadele (LV)', 'Swedbank Lithuania (LT)', 'SEB Lithuania (LT)',
    // Griekenland, Cyprus, Malta
    'National Bank of Greece (GR)', 'Piraeus Bank (GR)', 'Eurobank (GR)', 'Alpha Bank (GR)', 'Bank of Cyprus (CY)', 'Hellenic Bank (CY)',
    'Bank of Valletta (MT)', 'HSBC Malta (MT)',
    // Pan-Europees
    'Wise (EU)', 'Revolut (EU)', 'N26 (EU)', 'bunq (EU)', 'Trade Republic (EU)', 'Scalable Capital (EU)', 'Interactive Brokers (EU)',
    'DEGIRO (EU)', 'Lightyear (EU)', 'Trading 212 (EU)', 'eToro (EU)', 'Freedom24 (EU)', 'Bitpanda (EU)', 'Coinbase (EU)', 'Kraken (EU)', 'Raisin (EU)'
  ]
};
