import { describe, expect, it } from 'vitest';
import { detectKind, sanitizeFilename } from '../src/pipeline/fileValidation.js';
import { DocumentProcessingError } from '../src/utils/errors.js';
import { sample } from './helpers.js';

describe('file validation', () => {
  it('detects real PDFs, CSV and text by content, not by the browser MIME type', () => {
    expect(detectKind('a.pdf', sample('loan-application/03_food_business_licence.pdf')).kind).toBe('pdf');
    expect(detectKind('a.csv', sample('loan-application/02_bank_statement_summary.csv')).kind).toBe('csv');
    expect(detectKind('a.txt', sample('loan-application/01_application_form.txt')).kind).toBe('text');
    expect(detectKind('a.png', sample('loan-application/05_identity_card_scan.png')).kind).toBe('image');
  });

  it('rejects a text file renamed to .pdf', () => {
    expect(() => detectKind('x.pdf', sample('invalid/renamed_not_really.pdf'))).toThrowError(DocumentProcessingError);
    try {
      detectKind('x.pdf', sample('invalid/renamed_not_really.pdf'));
    } catch (e) {
      expect((e as DocumentProcessingError).code).toBe('CONTENT_MISMATCH');
    }
  });

  it('rejects unsupported extensions, empty files and binary data posing as CSV', () => {
    expect(() => detectKind('x.docx', sample('invalid/unsupported.docx'))).toThrow(/Unsupported file type/);
    expect(() => detectKind('x.txt', Buffer.alloc(0))).toThrow(/empty/);
    expect(() => detectKind('x.csv', sample('invalid/binary_garbage.csv'))).toThrow(/does not match/);
  });

  it('strips path traversal and unsafe characters from filenames', () => {
    expect(sanitizeFilename('../../etc/passwd')).toBe('passwd');
    expect(sanitizeFilename('..\\..\\windows\\evil<script>.txt')).toBe('evil_script_.txt');
    expect(sanitizeFilename('')).toBe('unnamed');
  });
});
