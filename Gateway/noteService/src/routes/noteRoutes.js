const express = require('express');
const { isObjectIdOrHexString } = require('mongoose');
const AppError = require('../utils/appError');
const { createNote, getNotes, getNoteById, getNotePdf, updateNote, deleteNote } = require('../controllers/noteController');
const { trustGatewayUser } = require('../middleware/gatewayAuthMiddleware');
const { createNoteValidation, updateNoteValidation } = require('../validators/noteValidator');

const router = express.Router();

router.use(trustGatewayUser);

router.param('id', (req, res, next, id) => {
  if (!isObjectIdOrHexString(id)) return next(new AppError(400, 'Invalid note ID'));
  return next();
});

router.post('/', createNoteValidation, createNote);
router.get('/', getNotes);
router.get('/:id/pdf', getNotePdf);
router.get('/:id', getNoteById);
router.patch('/:id', updateNoteValidation, updateNote);
router.delete('/:id', deleteNote);

module.exports = router;
