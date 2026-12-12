const Note = require('../models/Note');
const AppError = require('../utils/appError');
const logger = require('../config/logger');

const inTrash = { $type: 'date' };

const pdfFields = ({ pdf, pdfFileName }) => ({
  pdfData: Buffer.from(pdf, 'base64'),
  pdfFileName: pdfFileName || 'note-' + Date.now() + '.pdf',
  pdfContentType: 'application/pdf',
});

async function findOwnedNote(req, { trashed = false, action = 'access' } = {}) {
  const note = await Note.findById(req.params.id);
  if (!note || Boolean(note.deletedAt) !== trashed) throw new AppError(404, 'Note not found');
  if (note.user.toString() !== req.user._id.toString()) {
    throw new AppError(403, 'Not authorized to ' + action + ' this note');
  }
  return note;
}

const noteFilter = (req, deletedAt) => ({ _id: req.params.id, user: req.user._id, deletedAt });

const createNote = async (req, res, next) => {
  try {
    const { title, content, tags, pdf } = req.body;
    const noteData = { title, content, tags, user: req.user._id };

    if (pdf) Object.assign(noteData, pdfFields(req.body));

    const note = await Note.create(noteData);

    logger.info(`Note created by ${req.user.email}: ${note._id}`);

    res.status(201).json({ success: true, data: note });
  } catch (error) {
    next(error);
  }
};

const getNotes = async (req, res, next) => {
  try {
    const notes = await Note.find({ user: req.user._id, deletedAt: null }).sort({ createdAt: -1 });
    res.status(200).json({ success: true, count: notes.length, data: notes });
  } catch (error) {
    next(error);
  }
};

const getTrashedNotes = async (req, res, next) => {
  try {
    const notes = await Note.find({ user: req.user._id, deletedAt: inTrash })
      .select('-pdfData')
      .sort({ deletedAt: -1 });
    res.status(200).json({ success: true, count: notes.length, data: notes });
  } catch (error) {
    next(error);
  }
};

const getNoteById = async (req, res, next) => {
  try {
    const note = await findOwnedNote(req);
    res.status(200).json({ success: true, data: note });
  } catch (error) {
    next(error);
  }
};

const sendNotePdf = (trashed) => async (req, res, next) => {
  try {
    const note = await findOwnedNote(req, { trashed });
    if (!note.pdfData) return res.status(404).json({ success: false, error: 'PDF not found for this note' });

    res.attachment(note.pdfFileName || 'note.pdf');
    res.set('Content-Disposition', res.get('Content-Disposition').replace(/^attachment/, 'inline'));
    res.type('application/pdf').send(note.pdfData);
  } catch (error) {
    next(error);
  }
};

const getNotePdf = sendNotePdf(false);
const getTrashedNotePdf = sendNotePdf(true);

const updateNote = async (req, res, next) => {
  try {
    const note = await findOwnedNote(req, { action: 'update' });

    const { title, content, tags, pdf } = req.body;
    const updates = { title, content, tags };

    Object.keys(updates).forEach((key) => {
      if (updates[key] !== undefined) note[key] = updates[key];
    });

    if (pdf) Object.assign(note, pdfFields(req.body));

    // Guard the save if the note is moved to Trash after it was loaded.
    note.$where = { user: note.user, deletedAt: null };
    await note.save();

    logger.info(`Note updated by ${req.user.email}: ${note._id}`);

    res.status(200).json({ success: true, data: note });
  } catch (error) {
    if (error.name === 'DocumentNotFoundError') return next(new AppError(404, 'Note not found'));
    return next(error);
  }
};

const deleteNote = async (req, res, next) => {
  try {
    await findOwnedNote(req, { action: 'delete' });
    const { matchedCount } = await Note.updateOne(noteFilter(req, null), { $set: { deletedAt: new Date() } }, { timestamps: false });
    if (!matchedCount) return next(new AppError(404, 'Note not found'));
    logger.info(`Note moved to Trash by ${req.user.email}: ${req.params.id}`);
    res.status(200).json({ success: true, message: 'Note moved to Trash' });
  } catch (error) {
    next(error);
  }
};

const restoreNote = async (req, res, next) => {
  try {
    await findOwnedNote(req, { trashed: true, action: 'restore' });
    const note = await Note.findOneAndUpdate(noteFilter(req, inTrash), { $set: { deletedAt: null } }, {
      returnDocument: 'after', timestamps: false,
    }).select('-pdfData');
    if (!note) return next(new AppError(404, 'Note not found'));
    res.status(200).json({ success: true, data: note });
  } catch (error) {
    next(error);
  }
};

const deleteTrashedNote = async (req, res, next) => {
  try {
    await findOwnedNote(req, { trashed: true, action: 'delete' });
    const { deletedCount } = await Note.deleteOne(noteFilter(req, inTrash));
    if (!deletedCount) return next(new AppError(404, 'Note not found'));
    logger.info(`Note permanently deleted by ${req.user.email}: ${req.params.id}`);
    res.status(200).json({ success: true, message: 'Note permanently deleted' });
  } catch (error) {
    next(error);
  }
};

module.exports = {
  createNote, getNotes, getTrashedNotes, getNoteById, getNotePdf, getTrashedNotePdf,
  updateNote, deleteNote, restoreNote, deleteTrashedNote,
};
