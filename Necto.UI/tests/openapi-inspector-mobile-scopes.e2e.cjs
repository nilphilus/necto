const { run } = require('./qa-fixture.cjs')

run(async ({ p, assert }) => {
  await p.setViewportSize({ width: 320, height: 620 })
  await p.route('**/openapi.json', async route => {
    const response = await route.fetch()
    const document = await response.json()
    document.paths['/customer'].get.callbacks = {
      notify: { '{$request.body#/url}': { post: { responses: { 200: { description: 'OK' } } } } },
    }
    document.webhooks = { event: { post: { responses: { 200: { description: 'OK' } } } } }
    await route.fulfill({ response, json: document })
  })
  await p.reload()
  await p.getByRole('button', { name: 'Tools', exact: true }).click()
  await p.getByRole('button', { name: 'OpenAPI Inspector', exact: true }).click()
  const dialog = p.getByRole('dialog', { name: 'OpenAPI Inspector' })
  const scopes = dialog.getByRole('combobox', { name: 'OpenAPI fragment' })
  await scopes.selectOption('callbacks')
  await dialog.getByText('/paths/~1customer/get/callbacks', { exact: true }).waitFor()
  await scopes.selectOption('webhooks')
  await dialog.getByText('/webhooks', { exact: true }).waitFor()
  const fits = await dialog.locator('.inspector-tree button').first().evaluate(button => {
    const modal = button.closest('dialog')
    return modal.scrollTop === 0 && modal.scrollWidth <= modal.clientWidth &&
      button.getBoundingClientRect().bottom <= modal.getBoundingClientRect().bottom
  })
  assert.ok(fits, 'The first contract branch is visible before scrolling on a narrow viewport')
})
