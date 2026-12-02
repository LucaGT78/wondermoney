import { performance } from 'node:perf_hooks';
import { describe, expect, it } from 'vitest';

import {
  extractDataFromTransactionDescription,
  MAX_TRANSACTION_DESCRIPTION_LENGTH,
} from '../lib/entities/transactions/extract-description';

describe('extractDataFromTransactionDescription', () => {
  describe('bank pattern extraction', () => {
    it.each([
      // activobank
      ['activobank', 'COMPRA 1234 PAYPAL ACME STORE 35314369001 LU', 'ACME STORE', 'CARD_PAYMENT'],
      ['activobank', 'COMPRA 1234 PAYPAL ACME  STORE 35314369001 LU', 'ACME STORE', 'CARD_PAYMENT'],
      ['activobank', 'COMPRA 1192 MERCADO  CENTRAL CONTACTLESS', 'MERCADO CENTRAL ', 'CARD_PAYMENT'],
      ['activobank', 'PAG. ENERGIA NORTE', 'ENERGIA NORTE', 'PAYMENT'],
      ['activobank', 'TRF P/ POUPANCA', 'POUPANCA', 'TRANSFER'],
      ['activobank', 'TRF P  CONTA DESTINO', 'CONTA DESTINO', 'TRANSFER'],
      ['activobank', 'Ordem Pagamento s/Estrangeiro   ACME LTD.', 'ACME LTD.', 'TRANSFER'],
      ['activobank', 'TRF MB WAY P ALFA SERVICOS', 'MB WAY P ALFA SERVICOS', 'TRANSFER'],
      ['activobank', 'TRF MB WAY DE BETA SERVICOS', 'MB WAY DE BETA SERVICOS', 'TRANSFER'],
      ['activobank', 'TRF. P/O  EMPRESA EXEMPLO', 'EMPRESA EXEMPLO', 'TRANSFER'],
      ['activobank', 'TRANSFERENCIA - SALARIO ACME', 'SALARIO ACME', 'TRANSFER'],
      ['activobank', 'DD 12345 TELECOM EXEMPLO 9988', 'TELECOM EXEMPLO', 'PAYMENT'],
      ['activobank', 'DD ! DD 12345 TELECOM EXEMPLO 9988', 'TELECOM EXEMPLO', 'PAYMENT'],
      ['activobank', 'DD12345 TELECOM EXEMPLO', 'TELECOM EXEMPLO', 'PAYMENT'],
      ['activobank', 'IMPOSTO DO SELO', 'IMPOSTO DO SELO', 'FEES'],
      ['activobank', 'DEPOSITO NUMERARIO   BALCAO NORTE', 'BALCAO NORTE', 'DEPOSIT'],
      // bankinter
      ['bankinter', 'COMPRA 1234.5678 MERCADO EXEMPLO', 'MERCADO EXEMPLO', 'CARD_PAYMENT'],
      ['bankinter', 'COMPRA 123456 MERCADO EXEMPLO', 'MERCADO EXEMPLO', 'CARD_PAYMENT'],
      ['bankinter', 'TRF. ATM 9988 CONTA DESTINO', 'CONTA DESTINO', 'TRANSFER'],
      ['bankinter', 'TRF A CREDITO SEPA+ - EMPRESA EXEMPLO', 'EMPRESA EXEMPLO', 'TRANSFER'],
      ['bankinter', 'Cobranca DD-12345 ENERGIA EXEMPLO', 'ENERGIA EXEMPLO', 'PAYMENT'],
      ['bankinter', 'PAGAMENTO DE SERVICOS', 'SERVICOS', 'PAYMENT'],
      ['bankinter', 'EMPRESTIMO HABITACAO', 'HABITACAO', 'LOAN'],
      // bcp
      ['bcp', 'COMPRA 4321 MERCADO EXEMPLO', 'MERCADO EXEMPLO', 'CARD_PAYMENT'],
      ['bcp', 'TRF P/ POUPANCA', 'POUPANCA', 'TRANSFER'],
      ['bcp', 'Ordem Pagamento s/Estrangeiro   ACME LTD.', 'ACME LTD.', 'TRANSFER'],
      ['bcp', 'TRF MB WAY DE CONTA ORIGEM', 'CONTA ORIGEM', 'TRANSFER'],
      ['bcp', 'TRF   DE CONTA ORIGEM', 'CONTA ORIGEM', 'TRANSFER'],
      ['bcp', 'TRF a DE !TRF b DE CONTA ORIGEM', 'CONTA ORIGEM', 'TRANSFER'],
      ['bcp', 'TRANSF EMPRESA EXEMPLO', 'EMPRESA EXEMPLO', 'TRANSFER'],
      ['bcp', 'TRANSFERENCIA - SALARIO ACME', 'SALARIO ACME', 'TRANSFER'],
      ['bcp', 'DD 12345 TELECOM EXEMPLO', 'TELECOM EXEMPLO', 'PAYMENT'],
      ['bcp', 'DD12345 TELECOM EXEMPLO', 'TELECOM EXEMPLO', 'PAYMENT'],
      ['bcp', 'COM.MAN.CONTA MENSAL', 'MENSAL', 'FEES'],
      ['bcp', 'COMISSAO TRF MBWAY 001', 'COMISSAO TRF MBWAY', 'FEES'],
      ['bcp', 'IMPOSTO SELO', 'IMPOSTO SELO', 'FEES'],
      ['bcp', 'DEPOSITO NUMERARIO   ATM 01', 'ATM 01', 'DEPOSIT'],
      ['bcp', 'LEV ATM 1234 CENTRO   MULTIBANCO', 'MULTIBANCO', 'ATM'],
      // bpi
      ['bpi', '01/09 COMPRA ELEC 1234/5678 MERCADO EXEMPLO', 'MERCADO EXEMPLO', 'CARD_PAYMENT'],
      ['bpi', '01/09/2026 COMPRA ELEC 1234/5678 MERCADO EXEMPLO', 'MERCADO EXEMPLO', 'CARD_PAYMENT'],
      ['bpi', 'linha1\r\n01/09 COMPRA ELEC 1234/5678 MERCADO EXEMPLO', 'MERCADO EXEMPLO', 'CARD_PAYMENT'],
      ['bpi', 'TRF CR SEPA 12345 DE ACME LDA', 'ACME LDA', 'TRANSFER'],
      ['bpi', 'MOBILIZACAO DEPOSITO A PRAZO 001', 'MOBILIZACAO DEPOSITO A PRAZO', 'TRANSFER'],
      ['bpi', 'TRF CR SEPA 12345 P/ CONTA DESTINO', 'CONTA DESTINO', 'TRANSFER'],
      ['bpi', '01/09 TRF CRED SEPA+ ELEC 12/34 CONTA DESTINO', 'CONTA DESTINO', 'TRANSFER'],
      ['bpi', 'COBR SEPA 998877 ENERGIA EXEMPLO', 'ENERGIA EXEMPLO', 'PAYMENT'],
      ['bpi', 'COBR SEPA REF123 ENERGIA EXEMPLO', 'ENERGIA EXEMPLO', 'PAYMENT'],
      ['bpi', '01/09 PAG. SERV. ATM 12345', 'PAG. SERV. ATM 12345', 'PAYMENT'],
      ['bpi', 'IMPOSTO DE SELO 01/09', 'IMPOSTO DE SELO', 'FEES'],
      ['bpi', 'COMISSAO MANUTENCAO CONTA', 'MANUTENCAO CONTA', 'FEES'],
      // montepio
      ['montepio', 'COMPRA   MERCADO EXEMPLO', 'MERCADO EXEMPLO', 'CARD_PAYMENT'],
      ['montepio', 'TR-SALARIO ACME', 'SALARIO ACME', 'TRANSFER'],
      ['montepio', 'TRF.CRED EMPRESA EXEMPLO', 'EMPRESA EXEMPLO', 'TRANSFER'],
      ['montepio', 'TRF.DE CONTA ORIGEM', 'CONTA ORIGEM', 'TRANSFER'],
      ['montepio', 'TRANSF.P/POUPANCA', 'POUPANCA', 'TRANSFER'],
      ['montepio', 'TRF.     CONTA DESTINO', 'CONTA DESTINO', 'TRANSFER'],
      ['montepio', 'TRF. P/ CONTA DESTINO', 'CONTA DESTINO', 'TRANSFER'],
      ['montepio', 'MGAM QUOTAS 2026', ' 2026', 'FEES'],
      ['montepio', 'COM. MANUTENCAO', 'MANUTENCAO', 'FEES'],
      ['montepio', 'ANUL.CPR MERCADO EXEMPLO', 'MERCADO EXEMPLO', 'REVERT'],
      ['montepio', 'PAG.SERV. ENERGIA EXEMPLO', 'PAG.SERV. ENERGIA EXEMPLO', 'PAYMENT'],
    ])('%s: %s', (bank, input, expectedMerchant, expectedType) => {
      expect(extractDataFromTransactionDescription(bank, input)).toEqual({
        description: expectedMerchant,
        merchant: expectedMerchant,
        type: expectedType,
        detected: true,
      });
    });

    it('returns the fallback for an unknown bank or unmatched description', () => {
      expect(extractDataFromTransactionDescription('unknown', 'COMPRA 1234 ACME')).toEqual({
        description: 'COMPRA 1234 ACME',
        merchant: 'COMPRA 1234 ACME',
        type: 'PAYMENT',
        detected: false,
      });

      expect(extractDataFromTransactionDescription('bcp', 'SALARIO ACME')).toEqual({
        description: 'SALARIO ACME',
        merchant: 'SALARIO ACME',
        type: 'PAYMENT',
        detected: false,
      });

      expect(extractDataFromTransactionDescription('bpi', 'COMPRA ELEC 12/34 MERCADO')).toEqual({
        description: 'COMPRA ELEC 12/34 MERCADO',
        merchant: 'COMPRA ELEC 12/34 MERCADO',
        type: 'PAYMENT',
        detected: false,
      });
    });
  });

  describe('subject length cap', () => {
    it('extracts descriptions up to MAX_TRANSACTION_DESCRIPTION_LENGTH', () => {
      const prefix = 'COMPRA 1234 ';
      const merchant = 'A'.repeat(MAX_TRANSACTION_DESCRIPTION_LENGTH - prefix.length);
      const description = `${prefix}${merchant}`;

      expect(description.length).toBe(MAX_TRANSACTION_DESCRIPTION_LENGTH);
      expect(extractDataFromTransactionDescription('activobank', description)).toEqual({
        description: merchant,
        merchant,
        type: 'CARD_PAYMENT',
        detected: true,
      });
    });

    it('skips regex extraction and returns the fallback past MAX_TRANSACTION_DESCRIPTION_LENGTH', () => {
      const description = `COMPRA 1234 ${'A'.repeat(MAX_TRANSACTION_DESCRIPTION_LENGTH)}`;

      expect(description.length).toBeGreaterThan(MAX_TRANSACTION_DESCRIPTION_LENGTH);
      expect(extractDataFromTransactionDescription('activobank', description)).toEqual({
        description,
        merchant: description,
        type: 'PAYMENT',
        detected: false,
      });
    });
  });

  describe('ReDoS resistance', () => {
    it.each([
      // Inside MAX_TRANSACTION_DESCRIPTION_LENGTH so every bank regex actually executes
      ['bpi slashes at max length (previously O(n^3))', 'bpi', '/'.repeat(MAX_TRANSACTION_DESCRIPTION_LENGTH)],
      ['bpi TRF CR at max length (previously O(n^2))', 'bpi', 'TRF CR 1 '.repeat(110)],
      ['activobank PAYPAL at max length', 'activobank', `COMPRA 1234 PAYPAL ${'a '.repeat(490)}`],
      ['activobank DD at max length (previously O(n^2))', 'activobank', 'DD a '.repeat(200)],
      ['activobank DD\\w+ at max length (previously O(n^2))', 'activobank', 'DD'.repeat(500)],
      ['bankinter COMPRA digits at max length (previously O(n^2))', 'bankinter', `COMPRA ${'1'.repeat(MAX_TRANSACTION_DESCRIPTION_LENGTH - 7)}`],
      ['bcp TRF DE at max length (previously O(n^2))', 'bcp', 'TRF '.repeat(250)],
      ['bcp DD at max length (previously O(n^2))', 'bcp', 'DD'.repeat(500)],
      // Oversized inputs (10k-50k chars) must also finish immediately
      ['activobank PAYPAL 10k "a "', 'activobank', `COMPRA 1234 PAYPAL ${'a '.repeat(5_000)}`],
      ['activobank DD 50k', 'activobank', 'DD a '.repeat(10_000)],
      ['bankinter COMPRA 30k digits', 'bankinter', `COMPRA ${'1'.repeat(30_000)}`],
      ['bcp TRF DE 40k', 'bcp', 'TRF '.repeat(10_000)],
      ['bpi slashes 10k', 'bpi', '/'.repeat(10_000)],
      ['bpi TRF CR 30k', 'bpi', 'TRF CR 1 '.repeat(3_333)],
    ])('completes in linear time for %s', (_label, bank, input) => {
      const start = performance.now();
      extractDataFromTransactionDescription(bank, input);
      const elapsedMs = performance.now() - start;

      expect(elapsedMs).toBeLessThan(25);
    });
  });
});
