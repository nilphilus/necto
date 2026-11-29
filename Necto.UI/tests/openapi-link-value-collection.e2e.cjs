const { run } = require('./qa-fixture.cjs')

run(async ({ p, assert }) => {
  await p.route('**/openapi.json', async route => {
    const response = await route.fetch()
    const document = await response.json()
    document.paths['/invoices'].post.parameters = [
      { in: 'header', name: 'tenant', required: true, schema: { type: 'string' } },
    ]
    document.paths['/customer'].get.responses['200'].links = {
      Tenant: { operationId: 'Create', parameters: { tenant: '$response.header.X-Tenant' } },
    }
    await route.fulfill({ response, json: document })
  })
  await p.route('**/customer', route => route.fulfill({ json: { id: 42 }, headers: { 'x-tenant': 'tenant-42' } }))
  await p.reload()
  await p.getByRole('button', { name: /POST Create invoice/ }).click()
  await p.getByRole('button', { name: 'Find request values', exact: true }).click()
  const wizard = p.getByRole('dialog', { name: 'Find request values' })
  await wizard.getByRole('button', { name: 'Send request', exact: true }).click()
  const choice = wizard.getByRole('combobox', { name: 'Use response value for header tenant' })
  await choice.getByRole('option', { name: /tenant-42/ }).waitFor({ state: 'attached' })
  await choice.selectOption('0')
  await wizard.getByRole('button', { name: 'Apply 1 value', exact: true }).click()
  assert.equal(await p.getByRole('textbox', { name: /tenant header/ }).inputValue(), 'tenant-42')
})
