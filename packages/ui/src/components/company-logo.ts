import type { Html } from '@effect/ui/html'

const LOGO_DEV_PUBLIC_KEY = 'pk_HK7SB86VQFC5dY_d-J4fmg'

export const CompanyLogo = <Msg>(h: Html.H<Msg>, input: { readonly domain: string; readonly class?: string | undefined }) => {
  const img = h.img.attrs({
    src: `https://img.logo.dev/${input.domain}?token=${LOGO_DEV_PUBLIC_KEY}`,
    alt: 'Company logo',
  })
  return input.class === undefined ? img : img.class(input.class)
}
