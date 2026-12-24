// The lid art logo library's logos (LogoLibrary.tsx): brands whose tools come in Systainers,
// as SVG files in public/images/lid-logos. Each names where its file came from and the licence
// the file was published under; the logos themselves are their owners' trademarks.

export interface LidLogo {
  id: string
  brand: string
  /** The file in public/images/lid-logos. */
  file: string
  /** More words a search finds it by (product lines, owners). */
  words?: string
  /** Where the file came from, and its licence. */
  source: string
  license: string
}

/**
 * Brands that ship tools, kits or supplies in Systainers (TANOS's own cases, the T-Loc / Systainer³
 * partners, and the Classic-style licensees: Makita MakPac, Hitachi/HiKOKI Hit-Case, Metabo
 * MetaLoc, Berner Bera Clic…). Logos come from Wikimedia Commons where it has one (public domain
 * unless noted), otherwise the brand's own logo file from its website (`Official logo file`). A few
 * were published white-on-dark and are recoloured to read on a light lid (noted).
 *
 * Brands that only publish raster logos have them traced to SVG (`traced to SVG`): the image is
 * cut down to the brand's own colours and each colour traced to curves. Files are adapted for
 * relief. A printed background would become a raised slab, so wordmarks have transparent ground
 * and reverse type in shaped emblems is cut through the emblem as a compound contour.
 *
 * No logo yet (no logo file found, or no reachable site): Veritas, ProFit,
 * Protool. Add their SVGs here (and the file to the folder) to list them.
 */
export const LID_LOGOS: LidLogo[] = [
  { id: 'tanos', brand: 'TANOS', file: 'tanos.svg', words: 'systainer maker', source: 'Official logo file from tanos.de', license: 'Trademark of its owner' },
  { id: 'festool', brand: 'Festool', file: 'festool.svg', words: 'tts tooltechnic systainer', source: 'Wikimedia Commons, File:Festool.svg', license: 'Public domain' },
  { id: 'makita', brand: 'Makita', file: 'makita.svg', words: 'makpac', source: 'Wikimedia Commons, File:Makita Logo.svg', license: 'Public domain' },
  { id: 'mafell', brand: 'Mafell', file: 'mafell.svg', words: 'maxi max t-max', source: 'Wikimedia Commons, File:Mafell logo.svg', license: 'Public domain' },
  { id: 'metabo', brand: 'Metabo', file: 'metabo.svg', words: 'metabox metaloc', source: 'Wikimedia Commons, File:Metabo Logo 2024.svg', license: 'Public domain' },
  { id: 'bosch', brand: 'Bosch', file: 'bosch.svg', words: 'professional', source: 'Wikimedia Commons, File:Bosch-logo.svg', license: 'Public domain' },
  { id: 'knipex', brand: 'Knipex', file: 'knipex.svg', words: 'pliers', source: 'Wikimedia Commons, File:Knipex logo.svg', license: 'Public domain' },
  { id: 'panasonic', brand: 'Panasonic', file: 'panasonic.svg', source: 'Wikimedia Commons, File:Panasonic logo (Blue).svg', license: 'Public domain' },
  { id: 'stihl', brand: 'Stihl', file: 'stihl.svg', source: 'Wikimedia Commons, File:Stihl Logo.svg', license: 'Public domain' },
  { id: 'hitachi', brand: 'Hitachi', file: 'hitachi.svg', words: 'hit-case hikoki koki', source: 'Wikimedia Commons, File:Hitachi logo.svg', license: 'Public domain' },
  { id: 'berner', brand: 'Berner', file: 'berner.svg', words: 'bera clic', source: 'Wikimedia Commons, File:Berner GmbH logo.svg', license: 'Public domain' },
  { id: 'wagner', brand: 'Wagner', file: 'wagner.svg', words: 'j. wagner spray', source: 'Wikimedia Commons, File:J. Wagner.svg', license: 'Public domain' },
  { id: 'graco', brand: 'Graco', file: 'graco.svg', words: 'spray', source: 'Wikimedia Commons, File:Graco logo.svg', license: 'Public domain' },
  { id: 'husqvarna', brand: 'Husqvarna', file: 'husqvarna.svg', source: 'Wikimedia Commons, File:Husqvarna logo.svg', license: 'Public domain' },
  { id: 'haefele', brand: 'Häfele', file: 'haefele.svg', words: 'haefele hafele', source: 'Wikimedia Commons, File:Häfele GmbH & Co KG Logo.svg', license: 'Public domain' },
  { id: 'remmers', brand: 'Remmers', file: 'remmers.svg', source: 'Wikimedia Commons, File:Remmers (Baustoffe) logo.svg', license: 'Public domain' },
  { id: 'sika', brand: 'Sika', file: 'sika.svg', source: 'Wikimedia Commons, File:Logo Sika AG.svg (with an unused embedded photo taken out)', license: 'Public domain' },
  { id: 'spax', brand: 'SPAX', file: 'spax.svg', words: 'screws', source: 'Wikimedia Commons, File:SPAX-Logo.svg', license: 'Public domain' },
  // Power tools and machinery
  { id: 'dewalt', brand: 'DeWalt', file: 'dewalt.svg', words: 'de walt', source: 'Wikimedia Commons, File:DeWalt Logo.svg', license: 'Public domain' },
  { id: 'hilti', brand: 'Hilti', file: 'hilti.svg', source: 'Wikimedia Commons, File:Hilti 2.svg', license: 'Public domain' },
  { id: 'hikoki', brand: 'HiKOKI', file: 'hikoki.svg', words: 'hitachi koki hit-case', source: 'Official logo file from dealer richard-schulze.de', license: 'Trademark of its owner' },
  { id: 'fein', brand: 'Fein', file: 'fein.svg', words: 'c. & e. fein multimaster', source: 'Official logo file from fein.com', license: 'Trademark of its owner' },
  { id: 'mirka', brand: 'Mirka', file: 'mirka.svg', words: 'deros abrasives sanding', source: 'Official logo file from mirka.com', license: 'Trademark of its owner' },
  { id: 'lamello', brand: 'Lamello', file: 'lamello.svg', words: 'zeta clamex', source: 'Official logo file from lamello.com', license: 'Trademark of its owner' },
  { id: 'shaper', brand: 'Shaper Tools', file: 'shaper.svg', words: 'origin', source: 'Official logo file from shapertools.com (header logo)', license: 'Trademark of its owner' },
  { id: 'menzer', brand: 'Menzer', file: 'menzer.svg', words: 'sanders', source: 'Official logo file from menzer-tools.com', license: 'Trademark of its owner' },
  { id: 'kraenzle', brand: 'Kränzle', file: 'kraenzle.svg', words: 'kraenzle kranzle pressure washer', source: 'Official logo file from kraenzle.com, recoloured from white to Kränzle blue', license: 'Trademark of its owner' },
  { id: 'vollmer', brand: 'Vollmer', file: 'vollmer.svg', words: 'sharpening', source: 'Official logo file from vollmergmbh.de', license: 'Trademark of its owner' },
  { id: 'novopress', brand: 'Novopress', file: 'novopress.svg', words: 'press fitting geberit', source: 'Official logo file from novopress.com', license: 'Trademark of its owner' },
  { id: 'wolff', brand: 'Wolff', file: 'wolff.svg', words: 'wolff tools floor uzin', source: 'Official logo file from wolff-tools.com, white lettering recoloured black', license: 'Trademark of its owner' },
  { id: 'triton', brand: 'Triton', file: 'triton.svg', source: 'Official logo file from tritontools.com (cropped to the artwork)', license: 'Trademark of its owner' },
  { id: 'starmix', brand: 'Starmix', file: 'starmix.svg', words: 'starbox vacuum', source: 'Official logo file from starmix.de', license: 'Trademark of its owner' },
  { id: 'braun', brand: 'BRAUN', file: 'braun.svg', words: 'braun maschinen strukturbürsten brushes', source: 'Logo image from the TANOS system partner page (tanos.de), traced to SVG (tagline left off)', license: 'Trademark of its owner' },
  { id: 'topspin', brand: 'Topspin', file: 'topspin.svg', words: 'topspin powertools', source: 'Logo image from the TANOS system partner page (tanos.de), traced to SVG (the small "Professional equipment" line left off)', license: 'Trademark of its owner' },
  { id: 'schneider-airsystems', brand: 'Schneider Airsystems', file: 'schneider-airsystems.svg', words: 'compressors air tools druckluft', source: 'Official logo image from schneider-airsystems.com, traced to SVG', license: 'Trademark of its owner' },
  { id: 'laegler', brand: 'Lägler', file: 'laegler.svg', words: 'laegler lagler floor sanders hummel', source: 'Official logo image from laegler.com, traced to SVG', license: 'Trademark of its owner' },
  { id: 'soleon', brand: 'Soleon', file: 'soleon.svg', words: 'drones', source: 'Official logo image from soleon.it, traced to SVG (tagline left off)', license: 'Trademark of its owner' },
  { id: 'tebo', brand: 'TEBO', file: 'tebo.svg', words: 'tebotools', source: 'Official logo image from tebotools.com, traced to SVG', license: 'Trademark of its owner' },
  // Jigs, clamps, hand tools and measuring
  { id: 'bessey', brand: 'Bessey', file: 'bessey.svg', words: 'clamps', source: 'Official logo file from bessey.de', license: 'Trademark of its owner' },
  { id: 'woodpeckers', brand: 'Woodpeckers', file: 'woodpeckers.svg', words: 'jigs', source: 'Official logo file from woodpeck.com', license: 'Trademark of its owner' },
  { id: 'kreg', brand: 'Kreg', file: 'kreg.svg', words: 'pocket hole jig', source: 'Official logo file from kregtool.com', license: 'Trademark of its owner' },
  { id: 'narex', brand: 'Narex', file: 'narex.svg', words: 'chisels', source: 'Official logo file from narex.cz', license: 'Trademark of its owner' },
  { id: 'felo', brand: 'Felo', file: 'felo.svg', words: 'screwdrivers', source: 'Official logo file from felo.com', license: 'Trademark of its owner' },
  { id: 'wera', brand: 'Wera', file: 'wera.svg', words: 'screwdrivers werkzeuge', source: 'Wikimedia Commons, File:Wera schwarz Logo ohne Effekt 4C.svg by WeraWerk (viewBox cropped to the artwork)', license: 'CC BY 3.0' },
  { id: 'stabila', brand: 'Stabila', file: 'stabila.svg', words: 'levels measuring', source: 'Wikimedia Commons, File:Stabila.svg', license: 'Public domain' },
  { id: 'stier', brand: 'STIER', file: 'stier.svg', source: 'Official logo file from stier.de', license: 'Trademark of its owner' },
  { id: 'ironside', brand: 'Ironside', file: 'ironside.svg', words: 'hand tools', source: 'Official logo file from ironside.de', license: 'Trademark of its owner' },
  { id: 'benchdogs', brand: 'Benchdog Tools', file: 'benchdogs.svg', words: 'benchdogs workbench', source: 'Official logo image from benchdogs.co.uk, traced to SVG', license: 'Trademark of its owner' },
  { id: 'lignatool', brand: 'LignaTool', file: 'lignatool.svg', words: 'timber dovetail', source: 'Lettering redrawn from Lignatool_Logo_110x14mm.png at lignatool.at', license: 'Trademark of its owner' },
  { id: 'u-scribe', brand: 'U-Scribe Jig', file: 'u-scribe.svg', words: 'uscribe scribing', source: 'Wordmark redrawn from the TANOS system partner page (tanos.de)', license: 'Trademark of its owner' },
  { id: 'dictum', brand: 'Dictum', file: 'dictum.svg', words: 'woodworking hand tools', source: 'Official logo image from dictum.com, traced to SVG', license: 'Trademark of its owner' },
  { id: 'famag', brand: 'FAMAG', file: 'famag.svg', words: 'drill bits forstner bohrer', source: 'Official logo image from famag.com, traced to SVG', license: 'Trademark of its owner' },
  { id: 'ruwi', brand: 'RUWI', file: 'ruwi.svg', words: 'carpentry', source: 'Official logo image from ruwi.de, traced to SVG', license: 'Trademark of its owner' },
  { id: 'artus', brand: 'ARTUS', file: 'artus.svg', words: 'surface repair oberflächen instandsetzung', source: 'Logo image from the TANOS system partner page (tanos.de), traced to SVG', license: 'Trademark of its owner' },
  // Fasteners, anchors and pneumatic tools
  { id: 'fischer', brand: 'fischer', file: 'fischer.svg', words: 'fischerwerke dübel anchors', source: 'Wikimedia Commons, File:Unternehmensgruppe-Fischer.svg', license: 'Public domain' },
  { id: 'senco', brand: 'SENCO', file: 'senco.svg', words: 'nailers staplers', source: 'Official logo file from senco.com, white lettering recoloured black', license: 'Trademark of its owner' },
  { id: 'mkt', brand: 'MKT', file: 'mkt.svg', words: 'anchors', source: 'Official logo file from mkt.de', license: 'Trademark of its owner' },
  { id: 'mungo', brand: 'Mungo', file: 'mungo.svg', words: 'anchors', source: 'Official logo file from mungo.swiss (header logo)', license: 'Trademark of its owner' },
  { id: 'prebena', brand: 'Prebena', file: 'prebena.svg', words: 'staplers nailers', source: 'Official logo file from prebena.de', license: 'Trademark of its owner' },
  { id: 'heco', brand: 'HECO', file: 'heco.svg', words: 'heco schrauben screws', source: 'Official logo image from heco-schrauben.de, traced to SVG', license: 'Trademark of its owner' },
  { id: 'richard-schulze', brand: 'Richard Schulze', file: 'richard-schulze.svg', words: 'staplers nailers heft nageltechnik', source: 'Official logo image from richard-schulze.de, traced to SVG (tagline left off)', license: 'Trademark of its owner' },
  // Electrical, HVAC and industrial
  { id: 'siemens', brand: 'Siemens', file: 'siemens.svg', source: 'Wikimedia Commons, File:Siemens AG logo.svg', license: 'Public domain' },
  { id: 'harting', brand: 'HARTING', file: 'harting.svg', words: 'connectors', source: 'Wikimedia Commons, File:Harting-Logo.svg', license: 'Public domain' },
  { id: 'fieldpiece', brand: 'Fieldpiece', file: 'fieldpiece.svg', words: 'hvac', source: 'Official logo file from fieldpiece-europe.com', license: 'Trademark of its owner' },
  { id: 'gok', brand: 'GOK', file: 'gok.svg', words: 'gas', source: 'Official logo file from gok.de', license: 'Trademark of its owner' },
  { id: 'janitza', brand: 'Janitza', file: 'janitza.svg', words: 'power quality', source: 'Official logo file from janitza.com', license: 'Trademark of its owner' },
  { id: 'stulz', brand: 'STULZ', file: 'stulz.svg', words: 'air conditioning', source: 'Wikimedia Commons, File:STULZ logo.svg', license: 'Public domain' },
  // Trade distributors and van racking
  { id: 'wuerth', brand: 'Würth', file: 'wuerth.svg', words: 'wuerth wurth orsy', source: 'Wikimedia Commons, File:Würth Logo 2010.svg', license: 'Public domain' },
  { id: 'bti', brand: 'BTI', file: 'bti.svg', words: 'befestigungstechnik', source: 'Wikimedia Commons, File:BTI Befestigungstechnik logo.svg', license: 'Public domain' },
  { id: 'ostermann', brand: 'Ostermann', file: 'ostermann.svg', words: 'edging', source: 'Official logo file from ostermann.eu', license: 'Trademark of its owner' },
  { id: 'gotools', brand: 'Gotools', file: 'gotools.svg', words: 'dealer', source: 'Official logo image from gotools.de, traced to SVG', license: 'Trademark of its owner' },
  { id: 'blizz-z', brand: 'blizz-z', file: 'blizz-z.svg', words: 'blizzz dealer', source: 'Official logo image from blizz-z.de, traced to SVG (tagline left off, white parts recoloured black)', license: 'Trademark of its owner' },
  { id: 'bott', brand: 'bott', file: 'bott.svg', words: 'van racking vario', source: 'Wikimedia Commons, File:Lo bott 300dpi.png, traced to SVG', license: 'CC0' },
  { id: 'edstrom', brand: 'System Edström', file: 'edstrom.svg', words: 'edstrom van racking', source: 'Official logo file from systemedstrom.com, white lettering recoloured black', license: 'Trademark of its owner' },
  // Chemicals, adhesives, painting and surface prep
  { id: '3m', brand: '3M', file: '3m.svg', words: 'abrasives tape', source: 'Wikimedia Commons, File:3M wordmark.svg', license: 'Public domain' },
  { id: 'tesa', brand: 'tesa', file: 'tesa.svg', words: 'tape', source: 'Wikimedia Commons, File:TESA-Logo.svg', license: 'Public domain' },
  { id: 'repaircare', brand: 'Repair Care', file: 'repaircare.svg', words: 'dry flex wood repair', source: 'Official logo file from repair-care.de', license: 'Trademark of its owner' },
  { id: 'storch', brand: 'Storch', file: 'storch.svg', words: 'painting', source: 'Official logo file from storch.de', license: 'Trademark of its owner' },
  { id: 'tapofix', brand: 'Tapofix', file: 'tapofix.svg', words: 'wallpaper', source: 'Official logo file from tapofix.shop', license: 'Trademark of its owner' },
  { id: 'janser', brand: 'Janser', file: 'janser.svg', words: 'flooring', source: 'Official logo file from janser.com', license: 'Trademark of its owner' },
  { id: 'otto-chemie', brand: 'OTTO-CHEMIE', file: 'otto-chemie.svg', words: 'otto sealants adhesives', source: 'Official logo image from otto-chemie.de, traced to SVG (tagline left off)', license: 'Trademark of its owner' },
  { id: 'novoryt', brand: 'Novoryt', file: 'novoryt.svg', words: 'wood repair', source: 'Official logo image from novoryt.com, traced to SVG', license: 'Trademark of its owner' },
  { id: 'cleho', brand: 'CleHo', file: 'cleho.svg', words: 'cleho surface repair', source: 'Official logo image from cleho.de, traced to SVG (tagline left off)', license: 'Trademark of its owner' },
  { id: 'cronitex', brand: 'Cronitex', file: 'cronitex.svg', words: 'cleaning', source: 'Official logo image from cronitex.de, traced to SVG', license: 'Trademark of its owner' },
  { id: 'sanosil', brand: 'Sanosil', file: 'sanosil.svg', words: 'disinfection', source: 'Official logo image from sanosil.com, traced to SVG (the mark only)', license: 'Trademark of its owner' },
  { id: 'pps', brand: 'PPS', file: 'pps.svg', words: 'pps vertrieb', source: 'Logo image from the TANOS system partner page (tanos.de), traced to SVG', license: 'Trademark of its owner' },
  // Building hardware
  { id: 'simonswerk', brand: 'Simonswerk', file: 'simonswerk.svg', words: 'hinges', source: 'Official logo file from simonswerk.com', license: 'Trademark of its owner' },
  { id: 'schellenberg', brand: 'Schellenberg', file: 'schellenberg.svg', words: 'roller shutters', source: 'Official logo file from schellenberg.de', license: 'Trademark of its owner' },
]

export const logoUrl = (l: LidLogo) => `${import.meta.env.BASE_URL}images/lid-logos/${l.file}`
