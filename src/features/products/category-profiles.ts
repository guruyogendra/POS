/**
 * Which variant attributes make sense for a category (UI guidance only — the database accepts any
 * attribute on any variant). Categories are matched by name keywords (the category itself or its
 * parent), so an owner-renamed category such as "Cotton dhotis" still gets the dhoti profile.
 * Unknown categories get the "general" profile, which shows every attribute.
 *
 * Which VALUES are offered for an attribute in a category is controlled separately by attribute
 * scopes (Catalogue masters → Attributes), e.g. S–XXXL only for Trousers/Vests/Briefs.
 */
import type { AttributeKind, Category } from '@/data/models'

import { ATTRIBUTE_KINDS, ATTRIBUTE_LABELS } from './catalog-utils'

export type ProfileId = 'garment' | 'bedsheet' | 'towel' | 'dhoti' | 'fabric' | 'general'

export interface CategoryProfile {
  id: ProfileId
  /** Attributes normally used, in display order. */
  kinds: AttributeKind[]
  /** Up to three attributes offered in "Generate variants". */
  generatorKinds: AttributeKind[]
  /** Category-specific labels (e.g. "Towel type" for size). */
  labels: Partial<Record<AttributeKind, string>>
  /** Whether the fabric-count field is relevant. */
  fabricCount: boolean
  hint: string
}

const PROFILES: Record<ProfileId, CategoryProfile> = {
  garment: {
    id: 'garment',
    kinds: ['size', 'colour', 'design', 'fabric'],
    generatorKinds: ['size', 'colour', 'design'],
    labels: { size: 'Size' },
    fabricCount: false,
    hint: 'Garments use sizes (S, M, L, XL, XXL, XXXL) plus colour and design.',
  },
  bedsheet: {
    id: 'bedsheet',
    kinds: ['size', 'dimension', 'colour', 'design', 'fabric'],
    generatorKinds: ['size', 'colour', 'design'],
    labels: { size: 'Bed size', dimension: 'Dimensions (W × L)' },
    fabricCount: true,
    hint: 'Bedsheets use a bed size (Single, Double, Queen, King) and/or exact dimensions.',
  },
  towel: {
    id: 'towel',
    kinds: ['size', 'dimension', 'gsm', 'colour', 'design', 'fabric'],
    generatorKinds: ['size', 'colour', 'gsm'],
    labels: { size: 'Towel type', dimension: 'Dimensions', gsm: 'GSM' },
    fabricCount: false,
    hint: 'Towels use a towel type (bath, hand, face), dimensions and GSM.',
  },
  dhoti: {
    id: 'dhoti',
    kinds: ['length', 'width', 'colour', 'design', 'fabric'],
    generatorKinds: ['length', 'colour', 'design'],
    labels: { design: 'Border / design', length: 'Length', width: 'Width' },
    fabricCount: true,
    hint: 'Dhotis and lungis have no garment size: use length, width, colour, border/design and fabric.',
  },
  fabric: {
    id: 'fabric',
    kinds: ['colour', 'design', 'fabric', 'width', 'quality'],
    generatorKinds: ['colour', 'design', 'width'],
    labels: {},
    fabricCount: true,
    hint: 'Fabrics are sold by length: use colour, design, fabric, width and quality.',
  },
  general: {
    id: 'general',
    kinds: [...ATTRIBUTE_KINDS],
    generatorKinds: ['size', 'colour', 'design'],
    labels: {},
    fabricCount: true,
    hint: 'All attributes are available for this category.',
  },
}

const RULES: [RegExp, ProfileId][] = [
  [/towel/, 'towel'],
  [/bed\s*sheet|bedsheet/, 'bedsheet'],
  [/dhoti|dhothi|veshti|lungi/, 'dhoti'],
  [/trouser|pant|vest|brief|shirt|innerwear|garment/, 'garment'],
  [/fabric|shirting|suiting|linen/, 'fabric'],
]

function profileIdForName(name: string): ProfileId | null {
  const n = name.trim().toLowerCase()
  for (const [re, id] of RULES) if (re.test(n)) return id
  return null
}

/** Profile for a category (checks the category name, then its parent's). */
export function categoryProfile(categoryId: string | null | undefined, categories: Pick<Category, 'id' | 'name' | 'parentId'>[]): CategoryProfile {
  const cat = categoryId ? categories.find((c) => c.id === categoryId) : undefined
  if (!cat) return PROFILES.general
  const own = profileIdForName(cat.name)
  if (own) return PROFILES[own]
  const parent = cat.parentId ? categories.find((c) => c.id === cat.parentId) : undefined
  const fromParent = parent ? profileIdForName(parent.name) : null
  return PROFILES[fromParent ?? 'general']
}

/** Profile by category name only (CSV import). */
export function categoryProfileByName(name: string): CategoryProfile {
  return PROFILES[profileIdForName(name) ?? 'general']
}

export function attributeLabel(kind: AttributeKind, profile: CategoryProfile): string {
  return profile.labels[kind] ?? ATTRIBUTE_LABELS[kind]
}
