import { Prisma } from '@prisma/client'

type Monetary = string | Prisma.Decimal
export function quotationTotals(items: { quantity: Monetary; unitPrice: Monetary }[], discountPct: Monetary, taxPct: Monetary) {
  const lines = items.map((item) => new Prisma.Decimal(item.quantity).mul(item.unitPrice).toDecimalPlaces(2))
  const subtotal = lines.reduce((sum, line) => sum.plus(line), new Prisma.Decimal(0))
  const discount = subtotal.mul(discountPct).div(100).toDecimalPlaces(2)
  const taxable = subtotal.minus(discount)
  const tax = taxable.mul(taxPct).div(100).toDecimalPlaces(2)
  return { lines, subtotal, discount, tax, total: taxable.plus(tax) }
}
