import { useQuery } from '@tanstack/react-query'
import { useParams } from 'react-router'

import { PageHeader } from '@/components/common/PageHeader'
import { QueryState } from '@/components/common/QueryState'
import { useApi } from '@/data/api-context'

import { emptyProduct, productToFormValues } from './product-form-schema'
import { ProductForm } from './ProductForm'
import { catalogKeys } from './queries'

export function NewProductPage() {
  return (
    <>
      <PageHeader title="Add product" description="Create a product with one or more sellable variants." />
      <ProductForm defaultValues={emptyProduct()} />
    </>
  )
}

export function EditProductPage() {
  const api = useApi()
  const { productId = '' } = useParams()
  const product = useQuery({ queryKey: catalogKeys.product(productId), queryFn: () => api.catalog.getProduct(productId), enabled: Boolean(productId) })

  return (
    <>
      <PageHeader title={product.data ? `Edit ${product.data.name}` : 'Edit product'} description={product.data ? `Code ${product.data.code}` : undefined} />
      <QueryState isLoading={product.isLoading} error={product.error} onRetry={() => void product.refetch()}>
        {product.data && <ProductForm key={product.data.id} productId={product.data.id} defaultValues={productToFormValues(product.data)} />}
      </QueryState>
    </>
  )
}
