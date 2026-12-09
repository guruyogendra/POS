import { describe, expect, it } from 'vitest'

import type { AttributeValue, Brand } from '@/data/models'

import { scopedAttributeValues, splitBrandsByCategory } from './catalog-utils'

const av = (id: string, value: string, isActive = true): AttributeValue => ({ id, attribute: 'size', value, sortOrder: 0, isActive })
const values = [av('s', 'S'), av('king', 'King size'), av('free', 'Free size'), av('old', 'Old', false)]
const scopes = [
  { attributeValueId: 's', categoryId: 'vests' },
  { attributeValueId: 'king', categoryId: 'bedsheets' },
]

describe('scopedAttributeValues', () => {
  it('offers unscoped values everywhere and scoped values only in their categories', () => {
    expect(scopedAttributeValues(values, scopes, 'size', 'vests').map((v) => v.id)).toEqual(['s', 'free'])
    expect(scopedAttributeValues(values, scopes, 'size', 'bedsheets').map((v) => v.id)).toEqual(['king', 'free'])
    expect(scopedAttributeValues(values, scopes, 'size', '').map((v) => v.id)).toEqual(['free'])
  })
  it('keeps the selected value visible even when inactive or out of scope', () => {
    expect(scopedAttributeValues(values, scopes, 'size', 'vests', 'king').map((v) => v.id)).toEqual(['s', 'king', 'free'])
    expect(scopedAttributeValues(values, scopes, 'size', 'vests', 'old').map((v) => v.id)).toEqual(['s', 'free', 'old'])
  })
  it('filters by attribute kind', () => {
    expect(scopedAttributeValues(values, scopes, 'colour', 'vests')).toEqual([])
  })
})

describe('splitBrandsByCategory', () => {
  const brand = (id: string, categoryIds: string[]): Brand => ({ id, name: id, sortOrder: 0, isActive: true, categoryIds })
  it('lists linked brands first', () => {
    const r = splitBrandsByCategory([brand('a', ['towels']), brand('b', ['dhotis']), brand('c', [])], 'dhotis')
    expect(r.linked.map((b) => b.id)).toEqual(['b'])
    expect(r.other.map((b) => b.id)).toEqual(['a', 'c'])
  })
  it('puts everything in "other" without a category', () => {
    expect(splitBrandsByCategory([brand('a', ['x'])], '').other).toHaveLength(1)
  })
})
