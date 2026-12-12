const { body, validationResult } = require('express-validator');

const validate = (req, res, next) => {
  const errors = validationResult(req);

  if (!errors.isEmpty()) {
    return res.status(400).json({
      success: false,
      errors: errors.array().map((error) => ({
        field: error.path,
        message: error.msg,
      })),
    });
  }

  next();
};

const PDF_MAX_BYTES = 8 * 1024 * 1024;

const pdfValidation = [
  body('pdf').optional({ values: 'null' }).isString().bail().custom((value) => {
    if (value === '') return true;
    const padding = value.endsWith('==') ? 2 : value.endsWith('=') ? 1 : 0;
    const unpaddedLength = value.length - padding;
    const decodedLength = Math.floor(unpaddedLength * 3 / 4);
    if (decodedLength > PDF_MAX_BYTES) throw new Error('PDF must be 8 MiB or smaller');
    if (/[^A-Za-z0-9+/]/.test(value.slice(0, unpaddedLength)) ||
        unpaddedLength % 4 === 1 || (padding && value.length % 4 !== 0) ||
        !Buffer.from(value.slice(0, 8), 'base64').subarray(0, 5).equals(Buffer.from('%PDF-'))) {
      throw new Error('PDF must contain a base64-encoded PDF file');
    }
    return true;
  }),
  body('pdfFileName').optional({ values: 'null' }).isString().bail().isLength({ max: 255 }),
  body('pdfContentType').optional({ values: 'null' }).equals('application/pdf'),
];

const createNoteValidation = [
  body('title').trim().isLength({ min: 2, max: 100 }).withMessage('Title must be between 2 and 100 characters'),
  body('content').trim().isLength({ min: 2 }).withMessage('Content must be at least 2 characters'),
  body('tags').optional().isArray().withMessage('Tags must be an array of strings'),
  ...pdfValidation,
  validate,
];

const updateNoteValidation = [
  body('title').optional().isLength({ min: 2, max: 100 }).withMessage('Title must be between 2 and 100 characters'),
  body('content').optional().isLength({ min: 2 }).withMessage('Content must be at least 2 characters'),
  body('tags').optional().isArray().withMessage('Tags must be an array of strings'),
  ...pdfValidation,
  validate,
];

module.exports = { createNoteValidation, updateNoteValidation };
