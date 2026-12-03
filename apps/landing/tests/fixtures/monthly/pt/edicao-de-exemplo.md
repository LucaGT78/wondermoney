---
# A test fixture, never published: the monthly collection reads src/content/monthly/ only.
# The figures and instruments are invented; the year 2099 keeps them from passing for real ones.
title: "O que muda no teu dinheiro em janeiro de 2099"
excerpt: "Edição de exemplo: escalões de IRS, salário mínimo, rendas e tarifas de eletricidade."
year: 2099
month: 1
publishedAt: 2099-01-08
topicKey: "2099-01"
essentials:
  - escaloes-irs
  - salario-minimo
  - rendas
items:
  - id: escaloes-irs
    section: taxes
    title: "A taxa do primeiro escalão de IRS desce"
    detail: "Aplica-se aos rendimentos de 2099; as tabelas de retenção mudam no mesmo dia."
    before: "13,00 %"
    after: "12,50 %"
    effectiveDate: 2099-01-01
    status: in-force
    source:
      title: "Lei n.º 99/2098, art. 68.º do Código do IRS"
      url: https://diariodarepublica.pt/dr/detalhe/lei/99-2098-000000
    relatedCalculator: toolIrsAnnual
  - id: salario-minimo
    section: pay
    title: "O salário mínimo nacional sobe"
    before: "1 000 €"
    after: "1 050 €"
    effectiveDate: 2099-01-01
    status: in-force
    source:
      title: "Decreto-Lei n.º 99/2098"
      url: https://diariodarepublica.pt/dr/detalhe/decreto-lei/99-2098-000001
    relatedCalculator: toolNetSalary
  - id: pensoes
    section: pay
    title: "As pensões são atualizadas"
    after: "+2,5 %"
    effectiveDate: 2099-01-01
    status: in-force
    source:
      title: "Portaria n.º 99/2098"
      url: https://diariodarepublica.pt/dr/detalhe/portaria/99-2098-000002
    relatedCalculator: toolStatePension
  - id: rendas
    section: housing
    title: "As rendas podem subir até ao coeficiente do ano"
    before: "1,0200"
    after: "1,0250"
    effectiveDate: 2099-01-01
    status: in-force
    source:
      title: "Aviso n.º 99/2098"
      url: https://diariodarepublica.pt/dr/detalhe/aviso/99-2098-000003
    relatedCalculator: toolRentUpdate
  - id: certificados
    section: savings
    title: "Nova taxa base dos Certificados de Aforro"
    before: "2,000 %"
    after: "1,900 %"
    effectiveDate: 2099-01-02
    status: in-force
    source:
      title: "IGCP: taxas de juro dos Certificados de Aforro em janeiro de 2099"
      url: https://www.igcp.pt/
    relatedCalculator: toolSavingsCertificates
  - id: tarifas-eletricidade
    section: energy
    title: "As tarifas de acesso às redes mudam a meio do ano"
    detail: "Diretiva publicada em dezembro; só se aplica a partir de julho."
    effectiveDate: 2099-07-01
    status: published
    source:
      title: "Diretiva da ERSE n.º 99/2098"
      url: https://www.erse.pt/
    relatedCalculator: toolElectricityTariffComparison
  - id: agregado-familiar
    section: deadlines
    title: "Último dia para comunicar o agregado familiar"
    effectiveDate: 2099-02-15
    status: in-force
    source:
      title: "Código do IRS, art. 13.º"
      url: https://info.portaldasfinancas.gov.pt/
  - id: iuc
    section: taxes
    title: "O IUC dos carros anteriores a 2007 passa a ter um teto anual"
    before: "Sem teto"
    after: "25 € por ano"
    effectiveDate: 2099-04-01
    status: approved
    source:
      title: "Decreto da Assembleia da República n.º 99/XX"
      url: https://www.parlamento.pt/
    relatedCalculator: toolVehicleTax
  - id: deducao-rendas
    section: housing
    title: "Proposta: subir a dedução das rendas no IRS"
    before: "700 €"
    after: "900 €"
    effectiveDate: 2100-01-01
    status: proposal
    source:
      title: "Proposta de Lei n.º 99/XX"
      url: https://www.parlamento.pt/
upcoming:
  - date: 2099-02-15
    title: "Prazo para comunicar o agregado familiar no Portal das Finanças"
    source:
      title: "Código do IRS, art. 13.º"
      url: https://info.portaldasfinancas.gov.pt/
  - date: 2099-01-29
    title: "Euribor: o BCE decide as taxas diretoras"
    source:
      title: "BCE: calendário das reuniões de política monetária"
      url: https://www.ecb.europa.eu/
    relatedCalculator: toolEuribor
---

Um parágrafo de comentário, escrito no corpo do Markdown, aparece depois das secções.
