import { Story } from '@effect/ui/testing'
import { expect, it } from 'vitest'

import { CreateOrganization, OrganizationCreateForm, OrganizationCreateFormMessage } from './OrganizationCreateForm.ui'

const message = OrganizationCreateFormMessage

it('organization form: nothing is sent until the name, the domains and the EULA pass', () => {
	const s = Story.start(OrganizationCreateForm, {})
	s.send(message.SubmittedForm())
	expect(s.pending).toEqual([])
	expect(s.model.form.submitted).toBe(true)
	s.send(message.UpdatedOrganizationName({ value: 'Acme' }))
	s.send(message.ClickedAddDomain())
	s.send(message.ChangedDomain({ id: 'domain-0', hostname: 'a.io' }))
	s.send(message.SubmittedForm())
	expect(s.pending).toEqual([])
	s.send(message.ChangedDomain({ id: 'domain-0', hostname: 'https://Acme.example.com/' }))
	s.send(message.SubmittedForm())
	expect(s.pending).toEqual([])
	s.send(message.ToggledEulaAccepted({ checked: true }))
	s.send(message.UpdatedInviteEmails({ value: 'a@b.co, nope\nc@d.io' }))
	s.send(message.SubmittedForm()).expectExact(CreateOrganization)
	expect(s.model.pending).toBe(true)
	expect(s.pending[0]?.command.args).toEqual({
		name: 'Acme',
		domains: ['acme.example.com'],
		inviteEmails: ['a@b.co', 'c@d.io'],
		eulaAccepted: true,
	})
	s.resolve(CreateOrganization, message.FailedCreateOrganization())
	expect(s.model.pending).toBe(false)
})

it('organization form: removing a domain keeps the others', () => {
	const s = Story.start(OrganizationCreateForm, {})
	s.send(message.ClickedAddDomain())
	s.send(message.ClickedAddDomain())
	s.send(message.RequestedRemoveDomain({ id: 'domain-0' }))
	expect(s.model.domains.map((row) => row.id)).toEqual(['domain-1'])
})
