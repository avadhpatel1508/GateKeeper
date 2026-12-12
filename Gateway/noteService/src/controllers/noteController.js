const Note = require('../models/Note');
const AppError = require('../utils/appError');
const logger = require('../config/logger');

const pdfFields = ({ pdf, pdfFileName }) => ({
  pdfData: Buffer.from(pdf, 'base64'),
  pdfFileName: pdfFileName || 'note-' + Date.now() + '.pdf',
  pdfContentType: 'application/pdf',
});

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
    const notes = await Note.find({ user: req.user._id }).sort({ createdAt: -1 });
    res.status(200).json({ success: true, count: notes.length, data: notes });
  } catch (error) {
    next(error);
  }
};

const getNoteById = async (req, res, next) => {
  try {
    const note = await Note.findById(req.params.id);
    if (!note) return next(new AppError(404, 'Note not found'));
    if (note.user.toString() !== req.user._id.toString()) return next(new AppError(403, 'Not authorized to access this note'));

    res.status(200).json({ success: true, data: note });
  } catch (error) {
    next(error);
  }
};

const getNotePdf = async (req, res, next) => {
  try {
    const note = await Note.findById(req.params.id);
    if (!note) return next(new AppError(404, 'Note not found'));
    if (note.user.toString() !== req.user._id.toString()) return next(new AppError(403, 'Not authorized to access this note'));
    if (!note.pdfData) return res.status(404).json({ success: false, error: 'PDF not found for this note' });

    res.attachment(note.pdfFileName || 'note.pdf');
    res.set('Content-Disposition', res.get('Content-Disposition').replace(/^attachment/, 'inline'));
    res.type('application/pdf').send(note.pdfData);
  } catch (error) {
    next(error);
  }
};

const updateNote = async (req, res, next) => {
  try {
    const note = await Note.findById(req.params.id);
    if (!note) return next(new AppError(404, 'Note not found'));
    if (note.user.toString() !== req.user._id.toString()) return next(new AppError(403, 'Not authorized to update this note'));

    const { title, content, tags, pdf } = req.body;
    const updates = { title, content, tags };

    Object.keys(updates).forEach((key) => {
      if (updates[key] !== undefined) note[key] = updates[key];
    });

    if (pdf) Object.assign(note, pdfFields(req.body));

    await note.save();

    logger.info(`Note updated by ${req.user.email}: ${note._id}`);

    res.status(200).json({ success: true, data: note });
  } catch (error) {
    next(error);
  }
};

const deleteNote = async (req, res, next) => {
  try {
    const note = await Note.findById(req.params.id);
    if (!note) return next(new AppError(404, 'Note not found'));
    if (note.user.toString() !== req.user._id.toString()) return next(new AppError(403, 'Not authorized to delete this note'));

    await note.deleteOne();

    logger.info(`Note deleted by ${req.user.email}: ${note._id}`);

    res.status(200).json({ success: true, message: 'Note deleted' });
  } catch (error) {
    next(error);
  }
};

module.exports = { createNote, getNotes, getNoteById, getNotePdf, updateNote, deleteNote };
