import { describe, expect, it } from 'vitest'

import { defaultPatternFor, effectivePattern, generateVariants, generateVariantsByAxes, renderSku, sanitizeSku, sanitizeSkuPart } from './variant-generator'

const S = { id: 's', value: 'S' }
const M = { id: 'm', value: 'M' }
const L = { id: 'l', value: 'L' }
const WHITE = { id: 'w', value: 'White' }
const SKY = { id: 'sb', value: 'Sky Blue' }

describe('sanitising', () => {
  it('keeps only SKU-safe characters and turns spaces into dashes', () => {
    expect(sanitizeSkuPart('Sky Blue')).toBe('Sky-Blue')
    expect(sanitizeSkuPart('King size (90×100)')).toBe('King-size-90100')
    expect(sanitizeSkuPart('a  --  b')).toBe('a-b')
    expect(sanitizeSkuPart('Ok._/-x')).toBe('Ok._/-x')
  })
  it('trims separators at the ends and limits the length to 40', () => {
    expect(sanitizeSku('-VST--S-')).toBe('VST-S')
    expect(sanitizeSku('A'.repeat(50))).toHaveLength(40)
    expect(sanitizeSku('A'.repeat(39) + '-B')).toBe('A'.repeat(39))
  })
  it('drops empty tokens cleanly', () => {
    expect(renderSku('{CODE}-{SIZE}-{COLOUR}', { code: 'VST', size: 'M', colour: '', design: '' })).toBe('VST-M')
    expect(renderSku('{CODE}-{SIZE}-{COLOR}', { code: 'VST', size: '', colour: 'Red', design: '' })).toBe('VST-Red')
    expect(renderSku('{code}/{design}', { code: 'V 1', size: '', colour: '', design: 'Check #2' })).toBe('V-1/Check-2')
  })
  it('adds missing tokens for dimensions with several values', () => {
    expect(effectivePattern('{CODE}', { sizes: 2, colours: 1, designs: 3 })).toBe('{CODE}-{SIZE}-{DESIGN}')
    expect(effectivePattern('', { sizes: 1, colours: 1, designs: 0 })).toBe('{CODE}-{SIZE}-{COLOUR}')
    expect(effectivePattern('{CODE}-{COLOR}', { sizes: 0, colours: 2, designs: 0 })).toBe('{CODE}-{COLOR}')
  })
})

describe('generateVariants', () => {
  it('creates every size × colour combination with unique SKUs', () => {
    const r = generateVariants({ productCode: 'VST', pattern: '{CODE}-{SIZE}-{COLOUR}', sizes: [S, M, L], colours: [WHITE, SKY], designs: [], existing: [] })
    expect(r.variants.map((v) => v.sku)).toEqual(['VST-S-White', 'VST-S-Sky-Blue', 'VST-M-White', 'VST-M-Sky-Blue', 'VST-L-White', 'VST-L-Sky-Blue'])
    expect(new Set(r.variants.map((v) => v.sku.toLowerCase())).size).toBe(6)
    expect(r.variants[0]).toEqual({ sku: 'VST-S-White', sizeId: 's', colourId: 'w', designId: '' })
    expect(r.skippedExisting).toBe(0)
  })

  it('works with sizes only', () => {
    const r = generateVariants({ productCode: 'VST', pattern: '{CODE}-{SIZE}-{COLOUR}', sizes: [S, M, L], colours: [], designs: [], existing: [] })
    expect(r.variants.map((v) => v.sku)).toEqual(['VST-S', 'VST-M', 'VST-L'])
  })

  it('skips combinations that already exist', () => {
    const r = generateVariants({
      productCode: 'VST',
      pattern: '{CODE}-{SIZE}',
      sizes: [S, M, L],
      colours: [],
      designs: [],
      existing: [{ sku: 'OLD-M', sizeId: 'm', colourId: '', designId: '' }],
    })
    expect(r.variants.map((v) => v.sizeId)).toEqual(['s', 'l'])
    expect(r.skippedExisting).toBe(1)
  })

  it('never reuses an existing SKU (case-insensitive) and keeps generated SKUs unique', () => {
    const r = generateVariants({
      productCode: 'VST',
      pattern: '{CODE}',
      sizes: [S],
      colours: [],
      designs: [],
      existing: [{ sku: 'vst', sizeId: 'x', colourId: '', designId: '' }],
    })
    // Only one size → no token added; 'VST' is taken → suffix.
    expect(r.variants.map((v) => v.sku)).toEqual(['VST-2'])
  })

  it('appends missing tokens so several values do not collide', () => {
    const r = generateVariants({ productCode: 'BS', pattern: '{CODE}', sizes: [S, M], colours: [], designs: [], existing: [] })
    expect(r.variants.map((v) => v.sku)).toEqual(['BS-S', 'BS-M'])
  })

  it('returns nothing when no values are chosen', () => {
    expect(generateVariants({ productCode: 'X', pattern: '', sizes: [], colours: [], designs: [], existing: [] }).variants).toEqual([])
  })

  it('includes designs when chosen', () => {
    const r = generateVariants({
      productCode: 'LG',
      pattern: '{CODE}-{SIZE}-{COLOUR}-{DESIGN}',
      sizes: [],
      colours: [WHITE],
      designs: [{ id: 'd1', value: 'Check' }, { id: 'd2', value: 'Stripe' }],
      existing: [],
    })
    expect(r.variants.map((v) => v.sku)).toEqual(['LG-White-Check', 'LG-White-Stripe'])
  })
})

describe('generateVariantsByAxes (category-specific attributes)', () => {
  const L1 = { id: 'l1', value: '4 m' }
  const L2 = { id: 'l2', value: '2 m' }
  it('uses length instead of size for dhotis, with a matching default pattern', () => {
    const pattern = defaultPatternFor(['length', 'colour', 'design'])
    expect(pattern).toBe('{CODE}-{LENGTH}-{COLOUR}')
    const r = generateVariantsByAxes({
      productCode: 'DH',
      pattern,
      axes: [
        { kind: 'length', values: [L1, L2] },
        { kind: 'colour', values: [WHITE] },
        { kind: 'design', values: [] },
      ],
      existing: [],
    })
    expect(r.variants).toEqual([
      { sku: 'DH-4-m-White', ids: { length: 'l1', colour: 'w', design: '' } },
      { sku: 'DH-2-m-White', ids: { length: 'l2', colour: 'w', design: '' } },
    ])
  })

  it('appends tokens for GSM / dimension axes and skips existing combinations', () => {
    const r = generateVariantsByAxes({
      productCode: 'TW',
      pattern: '{CODE}',
      axes: [
        { kind: 'size', values: [{ id: 'bath', value: 'Bath towel' }] },
        { kind: 'gsm', values: [{ id: 'g4', value: '400' }, { id: 'g5', value: '500' }] },
      ],
      existing: [{ sku: 'X', ids: { size: 'bath', gsm: 'g5' } }],
    })
    expect(r.variants.map((v) => v.sku)).toEqual(['TW-400'])
    expect(r.skippedExisting).toBe(1)
  })
})
