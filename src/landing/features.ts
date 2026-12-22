import type { FeatureId } from './hero/heroModels'

/** The features floating in the hero, in layout order. */
export const HERO_FEATURES: { id: FeatureId; name: string; tag: string; href: string }[] = [
  { id: 'studio', name: 'Studio', tag: 'Design, plan and review every cut', href: '/studio' },
  { id: 'trace', name: 'Trace', tag: 'Sketch on paper, get clean paths', href: '/studio' },
  { id: 'joinery', name: 'Joinery', tag: 'Dovetails and joints, cut to fit', href: '/joinery' },
  { id: 'carve', name: '3D Carve', tag: 'Reliefs sliced into layers', href: '/3d-carve' },
  { id: 'systainer', name: 'Systainer Insert', tag: 'Foam inserts shaped round your tools', href: '/systainer' },
  { id: 'bits', name: 'Bit Gallery', tag: 'Every Shaper bit, set up once', href: '/bits' },
  { id: 'caliper', name: 'Connected Caliper', tag: 'Measure, and the number is there', href: '#caliper' },
  { id: 'tape', name: 'Tape Generator', tag: 'Print your own domino tape', href: '/account?page=tape' },
]
