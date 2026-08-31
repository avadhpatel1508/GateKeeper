const Note = require('../models/Note');
const AppError = require('../utils/appError');
const logger = require('../config/logger');

const createNote = async (req, res, next) => {
  try {
    const { title, content, tags, pdf, pdfFileName, pdfContentType } = req.body;
    const noteData = { title, content, tags, user: req.user._id };

    if (pdf) {
      noteData.pdfData = Buffer.from(pdf, 'base64');
      noteData.pdfFileName = pdfFileName || `note-${Date.now()}.pdf`;
      noteData.pdfContentType = pdfContentType || 'application/pdf';
    }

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

    res.set('Content-Type', note.pdfContentType || 'application/pdf');
    res.set('Content-Disposition', `inline; filename="${note.pdfFileName || 'note.pdf'}"`);
    res.send(note.pdfData);
  } catch (error) {
    next(error);
  }
};

const updateNote = async (req, res, next) => {
  try {
    const note = await Note.findById(req.params.id);
    if (!note) return next(new AppError(404, 'Note not found'));
    if (note.user.toString() !== req.user._id.toString()) return next(new AppError(403, 'Not authorized to update this note'));

    const updates = (({ title, content, tags, pdf, pdfFileName, pdfContentType }) => ({ title, content, tags }))(req.body);

    Object.keys(updates).forEach((key) => {
      if (updates[key] !== undefined) note[key] = updates[key];
    });

    if (pdf) {
      note.pdfData = Buffer.from(pdf, 'base64');
      note.pdfFileName = pdfFileName || `note-${Date.now()}.pdf`;
      note.pdfContentType = pdfContentType || 'application/pdf';
    }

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
