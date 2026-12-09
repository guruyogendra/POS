import { describe, expect, it } from 'vitest'

import { attributeLabel, categoryProfile, categoryProfileByName } from './category-profiles'

const cats = [
  { id: 'c-tr', name: 'Trousers', parentId: null },
  { id: 'c-bed', name: 'Bedsheets', parentId: null },
  { id: 'c-face', name: 'Face towels', parentId: null },
  { id: 'c-dh', name: 'Dhotis', parentId: null },
  { id: 'c-dh-kids', name: 'Kids', parentId: 'c-dh' },
  { id: 'c-other', name: 'Other textile products', parentId: null },
]

describe('categoryProfile', () => {
  it('garments use sizes', () => {
    const p = categoryProfile('c-tr', cats)
    expect(p.id).toBe('garment')
    expect(p.kinds).toContain('size')
    expect(p.generatorKinds[0]).toBe('size')
  })

  it('bedsheets use bed size and dimensions', () => {
    const p = categoryProfile('c-bed', cats)
    expect(p.kinds).toEqual(expect.arrayContaining(['size', 'dimension']))
    expect(attributeLabel('size', p)).toBe('Bed size')
  })

  it('towels use towel type, dimensions and GSM', () => {
    const p = categoryProfile('c-face', cats)
    expect(p.kinds).toEqual(expect.arrayContaining(['size', 'dimension', 'gsm']))
    expect(attributeLabel('size', p)).toBe('Towel type')
  })

  it('dhotis and lungis have no size selector; subcategories inherit from the parent', () => {
    for (const p of [categoryProfile('c-dh', cats), categoryProfile('c-dh-kids', cats), categoryProfileByName('Lungi')]) {
      expect(p.id).toBe('dhoti')
      expect(p.kinds).not.toContain('size')
      expect(p.kinds).toEqual(expect.arrayContaining(['length', 'width', 'colour', 'design', 'fabric']))
      expect(attributeLabel('design', p)).toBe('Border / design')
    }
  })

  it('unknown or missing categories show every attribute', () => {
    expect(categoryProfile('c-other', cats).id).toBe('general')
    expect(categoryProfile('', cats).kinds).toHaveLength(9)
  })
})
