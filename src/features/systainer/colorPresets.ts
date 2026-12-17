// Customize's preset colours: the Systainer's own (TANOS's standard RAL range, the colours a
// Systainer³ body, catch and handle come in) and the tool brands people match their cases to.
//
// TANOS lists its standard colours as RAL 7035 light grey (the classic Festool/TANOS Systainer),
// 7016 anthracite, 9004 black, 1007 daffodil yellow, 2011 deep orange, 3002 carmine red, 5015 sky
// blue, 5003 sapphire blue and 6001 emerald green, with HKS 43 K signal blue for catches; the older
// T-Loc range had 9016 white too. RAL colours are given as their usual sRGB equivalents.
//
// Most tool brands wear two colours (a signature colour and the black or grey of the housings), so
// each brand's colours sit together (`brand`). Brand colours aren't published as hex by most
// brands; these are the values in common use: Makita PMS 321, DeWalt's yellow (ES283, ~RGB 254 192
// 22) and logo black, Hilti's palette #D2051E / #524F53 / #D7CEBD, Bosch Power Tools' red #ED0007,
// Festool's RAL 6018 yellow-green and RAL 5004 black-blue, Ryobi's Barberry #D3DF19, Milwaukee
// #DB011C, Stanley Black & Decker's yellow #FFDB0A. Bosch is blue for Professional and green for
// DIY; Makita's MT range is red-orange. The other brands that ship in Systainers (grouped as the
// chooser shows them) take their colours from their logo files' own fills ("… logo"), else the
// main colour of their website (its domain). Those marked `approx` (no published value found) are
// matched by eye to the tools. Brands with no colour that could be checked (Topspin, ProFit,
// Protool, SENCO, FAMAG, Veritas, PPS Vertrieb) are left out rather than guessed, as is HARTING,
// whose yellow is Schneider's: every preset is a different colour, so a colour names one preset.

export interface ColorPreset {
  name: string
  hex: string
  /** Where the colour comes from, for its tooltip. */
  note?: string
  /** No published value: matched by eye. */
  approx?: boolean
  /** The brand it belongs to: a brand's colours are shown together. */
  brand?: string
}

export interface PresetGroup {
  label: string
  colors: ColorPreset[]
}

export const COLOR_PRESETS: PresetGroup[] = [
  {
    label: 'Systainer',
    colors: [
      { name: 'Systainer grey', hex: '#cbd0cc', note: 'RAL 7035 light grey' },
      { name: 'Anthracite', hex: '#293133', note: 'RAL 7016' },
      { name: 'Systainer black', hex: '#282828', note: 'RAL 9004 signal black' },
      { name: 'White', hex: '#f4f4f4', note: 'RAL 9016 traffic white' },
      { name: 'Daffodil yellow', hex: '#e2a300', note: 'RAL 1007' },
      { name: 'Deep orange', hex: '#ec7c26', note: 'RAL 2011' },
      { name: 'Carmine red', hex: '#9b2423', note: 'RAL 3002' },
      { name: 'Sky blue', hex: '#2271b3', note: 'RAL 5015' },
      { name: 'Signal blue', hex: '#005b9f', note: 'HKS 43 K' },
      { name: 'TANOS blue', hex: '#004f9f', note: 'tanos.de' },
      { name: 'Sapphire blue', hex: '#1f3855', note: 'RAL 5003' },
      { name: 'Emerald green', hex: '#287233', note: 'RAL 6001' },
    ],
  },
  {
    label: 'Power tools',
    colors: [
      { name: 'Festool green', hex: '#57a639', brand: 'Festool', note: 'RAL 6018 yellow green' },
      { name: 'Festool black-blue', hex: '#18171c', brand: 'Festool', note: 'RAL 5004' },
      { name: 'Mafell red', hex: '#e3051a', brand: 'Mafell', note: 'mafell.de' },
      { name: 'Mafell anthracite', hex: '#3c3c3b', brand: 'Mafell', approx: true },
      { name: 'Makita teal', hex: '#008c95', brand: 'Makita', note: 'PMS 321' },
      { name: 'Makita MT orange', hex: '#e4502a', brand: 'Makita', note: 'MT range', approx: true },
      { name: 'DeWalt yellow', hex: '#febd17', brand: 'DeWalt' },
      { name: 'DeWalt black', hex: '#000000', brand: 'DeWalt' },
      { name: 'Milwaukee red', hex: '#db011c', brand: 'Milwaukee' },
      { name: 'Milwaukee black', hex: '#1d1d1b', brand: 'Milwaukee', approx: true },
      { name: 'Bosch Professional blue', hex: '#00677f', brand: 'Bosch', approx: true },
      { name: 'Bosch DIY green', hex: '#3a9a35', brand: 'Bosch', approx: true },
      { name: 'Bosch red', hex: '#ed0007', brand: 'Bosch' },
      { name: 'Hilti red', hex: '#d2051e', brand: 'Hilti' },
      { name: 'Hilti grey', hex: '#524f53', brand: 'Hilti' },
      { name: 'Hilti beige', hex: '#d7cebd', brand: 'Hilti' },
      { name: 'Metabo green', hex: '#1f6b3f', brand: 'Metabo', approx: true },
      { name: 'Metabo black', hex: '#222524', brand: 'Metabo', approx: true },
      { name: 'HiKOKI green', hex: '#03774a', brand: 'HiKOKI', note: 'HiKOKI logo' },
      { name: 'HiKOKI black', hex: '#1f2221', brand: 'HiKOKI', approx: true },
      { name: 'Mirka yellow', hex: '#fdc100', brand: 'Mirka', note: 'Mirka logo' },
      { name: 'Mirka black', hex: '#101820', brand: 'Mirka', note: 'Mirka logo' },
      { name: 'Fein orange', hex: '#e75b28', brand: 'Fein', note: 'Fein logo' },
      { name: 'Fein black', hex: '#1a1a18', brand: 'Fein', note: 'Fein logo' },
      { name: 'Panasonic blue', hex: '#0056a8', brand: 'Panasonic', note: 'Panasonic logo' },
      { name: 'Lamello red', hex: '#ac1e36', brand: 'Lamello', note: 'Lamello logo' },
      { name: 'Stihl orange', hex: '#f37a1f', brand: 'Stihl', note: 'stihl.de' },
      { name: 'Stihl grey', hex: '#7a7c7e', brand: 'Stihl', approx: true },
      { name: 'Shaper blue', hex: '#0038d1', brand: 'Shaper', note: 'shapertools.com' },
      { name: 'Menzer red', hex: '#c20019', brand: 'Menzer', note: 'Menzer logo' },
      { name: 'Menzer blue', hex: '#0042a0', brand: 'Menzer', note: 'menzer-tools.com' },
      { name: 'Braun Maschinen orange', hex: '#ff8044', brand: 'Braun Maschinen', note: 'braun-maschinen.de' },
      { name: 'Lägler green', hex: '#009840', brand: 'Lägler', note: 'Lägler logo' },
      { name: 'Lägler yellow', hex: '#ffe000', brand: 'Lägler', note: 'Lägler logo' },
      { name: 'Kränzle blue', hex: '#006ab3', brand: 'Kränzle', note: 'kraenzle.com' },
      { name: 'Vollmer blue', hex: '#0093dd', brand: 'Vollmer', note: 'Vollmer logo' },
      { name: 'Novopress red', hex: '#d9000d', brand: 'Novopress', note: 'Novopress logo' },
      { name: 'Wolff green', hex: '#b9cb00', brand: 'Wolff', note: 'Wolff logo' },
      { name: 'Wolff blue', hex: '#143d59', brand: 'Wolff', note: 'wolff-tools.com' },
      { name: 'Triton orange', hex: '#f18a00', brand: 'Triton', note: 'tritontools.com' },
      { name: 'Starmix red', hex: '#e2000f', brand: 'Starmix', note: 'Starmix logo' },
      { name: 'Schneider yellow', hex: '#ffd300', brand: 'Schneider Airsystems', note: 'schneider-airsystems.com' },
      { name: 'Schneider blue', hex: '#004970', brand: 'Schneider Airsystems', note: 'schneider-airsystems.com' },
      { name: 'Ryobi green', hex: '#d3df19', brand: 'Ryobi' },
      { name: 'Ryobi grey', hex: '#4b4e52', brand: 'Ryobi', approx: true },
      { name: 'Ridgid orange', hex: '#f36f21', brand: 'Ridgid', approx: true },
      { name: 'Ridgid grey', hex: '#6d6e71', brand: 'Ridgid', approx: true },
      { name: 'Black+Decker orange', hex: '#f68b1f', brand: 'Black+Decker', approx: true },
      { name: 'Black+Decker black', hex: '#1a1a1a', brand: 'Black+Decker', approx: true },
      { name: 'Stanley yellow', hex: '#ffdb0a', brand: 'Stanley', note: 'Stanley Black & Decker logo' },
      { name: 'Stanley black', hex: '#141414', brand: 'Stanley', approx: true },
      { name: 'Flex red', hex: '#e2001a', brand: 'Flex', approx: true },
      { name: 'Flex black', hex: '#202020', brand: 'Flex', approx: true },
      { name: 'Einhell red', hex: '#c4161c', brand: 'Einhell', approx: true },
      { name: 'Einhell grey', hex: '#3d3f42', brand: 'Einhell', approx: true },
      { name: 'WEN orange', hex: '#ff6900', brand: 'WEN' },
      { name: 'Husqvarna blue', hex: '#003985', brand: 'Husqvarna', note: 'Husqvarna logo' },
      { name: 'Wagner yellow', hex: '#ffcb00', brand: 'Wagner', note: 'wagner-group.com' },
      { name: 'Wagner teal', hex: '#006a7a', brand: 'Wagner', note: 'wagner-group.com' },
      { name: 'Graco blue', hex: '#00539f', brand: 'Graco', note: 'Graco logo' },
    ],
  },
  {
    label: 'Jigs, clamps & hand tools',
    colors: [
      { name: 'Bessey red', hex: '#e3000f', brand: 'Bessey', note: 'bessey.de' },
      { name: 'Woodpeckers red', hex: '#902123', brand: 'Woodpeckers' },
      { name: 'Kreg blue', hex: '#0d4e96', brand: 'Kreg', note: 'Kreg logo' },
      { name: 'Benchdogs green', hex: '#95c11e', brand: 'Benchdogs', note: 'benchdogs.co.uk' },
      { name: 'Dictum red', hex: '#a42a0b', brand: 'Dictum', note: 'dictum.com' },
      { name: 'Lignatool green', hex: '#80b820', brand: 'Lignatool', note: 'Lignatool logo' },
      { name: 'RUWI navy', hex: '#132846', brand: 'RUWI', note: 'RUWI logo' },
      { name: 'RUWI red', hex: '#b82028', brand: 'RUWI', note: 'RUWI logo' },
      { name: 'U-Scribe teal', hex: '#004f68', brand: 'U-Scribe Jig', note: 'u-scribejig.co.uk' },
      { name: 'U-Scribe green', hex: '#55b948', brand: 'U-Scribe Jig', note: 'u-scribejig.co.uk' },
      { name: 'Narex orange', hex: '#ff6600', brand: 'Narex', note: 'Narex logo' },
      { name: 'Tebo orange', hex: '#f07820', brand: 'Tebotools', note: 'Tebo logo' },
      { name: 'Knipex red', hex: '#e30614', brand: 'Knipex', note: 'Knipex logo' },
      { name: 'Felo yellow', hex: '#ffd500', brand: 'Felo', note: 'felo.com' },
      { name: 'Wera green', hex: '#54a684', brand: 'Wera', note: 'Wera logo' },
      { name: 'Wera black', hex: '#222221', brand: 'Wera', note: 'Wera logo' },
      { name: 'Stabila yellow', hex: '#ffcc00', brand: 'Stabila', note: 'Stabila logo' },
      { name: 'Stabila black', hex: '#1a171c', brand: 'Stabila', note: 'Stabila logo' },
      { name: 'STIER red', hex: '#c51315', brand: 'STIER', note: 'STIER logo' },
      { name: 'Gotools blue', hex: '#004060', brand: 'Gotools', note: 'gotools.de' },
      { name: 'Gotools red', hex: '#b30000', brand: 'Gotools', note: 'gotools.de' },
      { name: 'Ironside yellow', hex: '#fbba3e', brand: 'Ironside', note: 'Ironside logo' },
      { name: 'Ironside black', hex: '#212224', brand: 'Ironside', note: 'Ironside logo' },
    ],
  },
  {
    label: 'Fasteners & fixings',
    colors: [
      { name: 'SPAX green', hex: '#007744', brand: 'SPAX', note: 'SPAX logo' },
      { name: 'fischer red', hex: '#c50000', brand: 'fischer', note: 'fischer.de' },
      { name: 'HECO orange', hex: '#ff6700', brand: 'HECO', note: 'heco-schrauben.de' },
      { name: 'MKT red', hex: '#e30613', brand: 'MKT', note: 'MKT logo' },
      { name: 'MKT grey', hex: '#c6c6c6', brand: 'MKT', note: 'MKT logo' },
      { name: 'Mungo orange', hex: '#ec6608', brand: 'Mungo', note: 'Mungo logo' },
      { name: 'Mungo teal', hex: '#005d6d', brand: 'Mungo', note: 'mungo.swiss' },
      { name: 'Blizz-z yellow', hex: '#f9ee00', brand: 'Blizz-z', note: 'blizz-z.de' },
      { name: 'Blizz-z red', hex: '#d51317', brand: 'Blizz-z', note: 'blizz-z.de' },
      { name: 'Prebena green', hex: '#154734', brand: 'Prebena', note: 'prebena.de' },
    ],
  },
  {
    label: 'Electrical & industry',
    colors: [
      { name: 'Siemens petrol', hex: '#009999', brand: 'Siemens', note: 'Siemens logo' },
      { name: 'Fieldpiece yellow', hex: '#fabc34', brand: 'Fieldpiece', note: 'fieldpiece-europe.com' },
      { name: 'GOK blue', hex: '#0162a6', brand: 'GOK', note: 'GOK logo' },
      { name: 'Janitza blue', hex: '#1488c9', brand: 'Janitza', note: 'janitza.com' },
      { name: 'STULZ red', hex: '#e30016', brand: 'STULZ', note: 'STULZ logo' },
      { name: 'Cronitex orange', hex: '#e67817', brand: 'Cronitex', note: 'Cronitex logo' },
      { name: 'Soleon orange', hex: '#f07830', brand: 'Soleon', note: 'Soleon logo' },
      { name: 'Artus red', hex: '#8e0038', brand: 'Artus', note: 'Artus logo' },
    ],
  },
  {
    label: 'Trade & van racking',
    colors: [
      { name: 'Würth red', hex: '#cc0000', brand: 'Würth', note: 'Würth logo' },
      { name: 'Berner red', hex: '#ed1c24', brand: 'Berner', note: 'Berner logo' },
      { name: 'Berner blue', hex: '#0060ae', brand: 'Berner', note: 'Berner logo' },
      { name: 'BTI orange', hex: '#fe6e00', brand: 'BTI', note: 'BTI logo' },
      { name: 'BTI dark', hex: '#2b0000', brand: 'BTI', note: 'BTI logo' },
      { name: 'bott green', hex: '#13a538', brand: 'bott', note: 'bott.de' },
      { name: 'bott red', hex: '#e3000b', brand: 'bott', note: 'bott.de' },
      { name: 'Edström green', hex: '#2daa4a', brand: 'System Edström', note: 'systemedstrom.com' },
      { name: 'Edström navy', hex: '#221155', brand: 'System Edström', note: 'systemedstrom.com' },
      { name: 'Ostermann red', hex: '#e60000', brand: 'Ostermann', note: 'Ostermann logo' },
      { name: 'Häfele red', hex: '#d8123c', brand: 'Häfele', note: 'Häfele logo' },
      { name: 'Häfele grey', hex: '#918f90', brand: 'Häfele', note: 'Häfele logo' },
    ],
  },
  {
    label: 'Chemicals & surfaces',
    colors: [
      { name: '3M red', hex: '#ff0000', brand: '3M', note: '3M logo' },
      { name: 'tesa blue', hex: '#0f377f', brand: 'tesa', note: 'tesa.com' },
      { name: 'tesa red', hex: '#ec1a2d', brand: 'tesa', note: 'tesa logo' },
      { name: 'Remmers blue', hex: '#004294', brand: 'Remmers', note: 'Remmers logo' },
      { name: 'Remmers red', hex: '#e70018', brand: 'Remmers', note: 'Remmers logo' },
      { name: 'OTTO blue', hex: '#0069b4', brand: 'OTTO-CHEMIE', note: 'otto-chemie.de' },
      { name: 'Sika yellow', hex: '#fab500', brand: 'Sika', note: 'Sika logo' },
      { name: 'Sika red', hex: '#e61e0a', brand: 'Sika', note: 'Sika logo' },
      { name: 'Repair Care green', hex: '#007f3e', brand: 'Repair Care', note: 'Repair Care logo' },
      { name: 'Repair Care yellow', hex: '#ffdd00', brand: 'Repair Care', note: 'Repair Care logo' },
      { name: 'Novoryt red', hex: '#ed1b22', brand: 'Novoryt', note: 'novoryt.com' },
      { name: 'Cleho green', hex: '#58ac25', brand: 'Cleho', note: 'cleho.de' },
      { name: 'Cleho orange', hex: '#ee9a20', brand: 'Cleho', note: 'cleho.de' },
      { name: 'Sanosil blue', hex: '#0072b6', brand: 'Sanosil', note: 'sanosil-service.de' },
      { name: 'Sanosil orange', hex: '#fd7a00', brand: 'Sanosil', note: 'sanosil-service.de' },
      { name: 'Storch navy', hex: '#001734', brand: 'Storch', note: 'Storch logo' },
      { name: 'Tapofix red', hex: '#dd0b2f', brand: 'Tapofix', note: 'Tapofix logo' },
      { name: 'Janser blue', hex: '#006cb5', brand: 'Janser', note: 'Janser logo' },
      { name: 'Janser green', hex: '#07973e', brand: 'Janser', note: 'Janser logo' },
    ],
  },
  {
    label: 'Building hardware',
    colors: [
      { name: 'Simonswerk teal', hex: '#008a8e', brand: 'Simonswerk', note: 'simonswerk.com' },
      { name: 'Schellenberg yellow', hex: '#ffcc01', brand: 'Schellenberg', note: 'schellenberg.de' },
      { name: 'Richard Schulze orange', hex: '#ee6a0b', brand: 'Richard Schulze', note: 'richard-schulze.de' },
    ],
  },
]

/** The preset a colour is, if any (case-insensitive). */
export function presetFor(hex: string): ColorPreset | undefined {
  const h = hex.toLowerCase()
  for (const g of COLOR_PRESETS) for (const c of g.colors) if (c.hex === h) return c
  return undefined
}

/** The class of an open chooser palette (ColorChooser). */
export const COLOR_POP = 'sys-swatches'

/** True while a chooser's palette is open: the dialog's and editor's keys stand down for it. */
export const colorPopOpen = () => !!document.querySelector('.' + COLOR_POP)
