// The Fullstory account is Private by Default, so these check which parts of
// the site carry fs-unmask and which stay masked (see AGENTS_REFERENCE.md,
// "Fullstory consent and privacy"). Fullstory reads the classes from the DOM,
// so the specs assert the rendered classes rather than a recording.
describe('Fullstory privacy classes', () => {
  it('unmasks the docs app without changing its layout', () => {
    cy.visit('/api/commands/blur')
    cy.get('#__docusaurus > .fs-unmask')
      .should('have.css', 'display', 'contents')
      .find('main')
      .should('exist')
  })

  it('keeps the search modal, portaled to <body>, outside the unmasked app', () => {
    cy.visit('/api/commands/blur')
    cy.contains('Search ⌘K').click()
    cy.get('.DocSearch-Modal').should('be.visible')
    cy.get('.DocSearch-Modal').then(($modal) => {
      expect($modal[0].closest('.fs-unmask'), 'unmasked ancestor').to.be.null
    })
  })

  it('masks the search page, whose heading repeats the query', () => {
    cy.visit('/search?q=visit')
    cy.get('.fs-mask h1').should('exist')
  })

  it('masks the plugins-list search input', () => {
    cy.visit('/app/plugins/plugins-list')
    cy.get('[data-cy=plugins-search]').should('have.class', 'fs-mask')
  })
})
