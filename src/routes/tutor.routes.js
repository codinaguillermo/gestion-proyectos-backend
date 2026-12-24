const express = require('express');
const router = express.Router();
const tutorController = require('../controllers/tutor.controller');

// Rutas públicas para el formulario de registro de tutores (accedido desde QR)
router.get('/buscar/:dni', tutorController.buscarAlumnoPorDni);
router.post('/registrar', tutorController.registrarDatosTutor);

module.exports = router;