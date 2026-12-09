import { useQuery } from '@tanstack/react-query'
import { useParams } from 'react-router'

import { PageHeader } from '@/components/common/PageHeader'
import { QueryState } from '@/components/common/QueryState'
import { useApi } from '@/data/api-context'
import { useAuth } from '@/features/auth/use-auth'

import { emptyProduct, productToFormValues } from './product-form-schema'
import { ProductForm } from './ProductForm'
import { catalogKeys } from './queries'

export function NewProductPage() {
  const { can } = useAuth()
  return (
    <>
      <PageHeader title="Add product" description="Create a product with one or more sellable variants." />
      <ProductForm defaultValues={emptyProduct()} costLoaded={can('costs.view')} />
    </>
  )
}

export function EditProductPage() {
  const api = useApi()
  const { can } = useAuth()
  const { productId = '' } = useParams()
  // Costs are only loaded for users who may see them; without costs.view the form never sends a cost.
  const includeCost = can('costs.view')
  const product = useQuery({
    queryKey: catalogKeys.product(productId, includeCost),
    queryFn: () => api.catalog.getProduct(productId, { includeCost }),
    enabled: Boolean(productId),
  })

  return (
    <>
      <PageHeader title={product.data ? `Edit ${product.data.name}` : 'Edit product'} description={product.data ? `Code ${product.data.code}` : undefined} />
      <QueryState isLoading={product.isLoading} error={product.error} onRetry={() => void product.refetch()}>
        {product.data && (
          <ProductForm key={product.data.id} productId={product.data.id} defaultValues={productToFormValues(product.data)} costLoaded={includeCost} />
        )}
      </QueryState>
    </>
  )
}
