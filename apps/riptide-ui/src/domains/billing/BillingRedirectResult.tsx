import { Island } from '@humanlayer/ui/effect-ui/Island'

import { BillingRedirectResult as BillingRedirectResultUi } from './BillingRedirectResult.ui'

type BillingRedirectResultProps = {
	billing: string | undefined
	billingError: string | undefined
	onHandled: () => void
}

export function BillingRedirectResult({ billing, billingError, onHandled }: BillingRedirectResultProps) {
	return <Island component={BillingRedirectResultUi} props={{ billing, billingError }} onEmit={() => onHandled()} />
}
