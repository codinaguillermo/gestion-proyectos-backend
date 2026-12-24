const { Usuario } = require('../models');
const { enviarCorreoConfirmacionTutor } = require('../services/email.service');

/**
 * Propósito: Limpiar el valor de DNI recibido eliminando puntos, espacios y cualquier carácter no numérico.
 * Quién la llama: Funciones `buscarAlumnoPorDni` y `registrarDatosTutor` de este controlador.
 * Qué datos retorna: String con únicamente los dígitos del documento.
 */
const normalizarDni = (valor) => String(valor || '').replace(/\D/g, '');

/**
 * Propósito: Buscar un alumno activo por su DNI para el formulario público de tutores, devolviendo su Apellido, Nombre, estado de registro y, en caso de ya poseer correo de tutor cargado, los datos del tutor registrados para que pueda corroborarlos en modo solo lectura.
 * Quién la llama: Ruta pública `GET /api/tutores/buscar/:dni` desde `TutoresView.vue`.
 * Qué datos retorna: Respuesta HTTP JSON con `{ success: boolean, data?: { apellido, nombre, yaRegistrado, tutor?: { apellido_tutor, nombre_tutor, telefono_tutor, email_tutor } }, mensaje?: string }`.
 */
const buscarAlumnoPorDni = async (req, res) => {
    try {
        const dniLimpio = normalizarDni(req.params.dni);

        if (!dniLimpio || dniLimpio.length < 6) {
            return res.status(400).json({
                success: false,
                mensaje: 'Ingresá un DNI válido (solo números).'
            });
        }

        const alumno = await Usuario.findOne({
            where: {
                dni: dniLimpio,
                rol_id: 3
            },
            attributes: [
                'apellido',
                'nombre',
                'apellido_tutor',
                'nombre_tutor',
                'telefono_tutor',
                'email_tutor'
            ]
        });

        if (!alumno) {
            return res.status(404).json({
                success: false,
                mensaje: 'No se encontró ningún alumno registrado con ese DNI.'
            });
        }

        const yaRegistrado = Boolean(alumno.email_tutor && alumno.email_tutor.trim() !== '');

        return res.json({
            success: true,
            data: {
                apellido: alumno.apellido,
                nombre: alumno.nombre,
                yaRegistrado,
                tutor: yaRegistrado
                    ? {
                        apellido_tutor: alumno.apellido_tutor || '',
                        nombre_tutor: alumno.nombre_tutor || '',
                        telefono_tutor: alumno.telefono_tutor || '',
                        email_tutor: alumno.email_tutor || ''
                    }
                    : null
            }
        });
    } catch (error) {
        console.error('[TUTOR CONTROLLER] Error al buscar alumno por DNI:', error);
        return res.status(500).json({
            success: false,
            mensaje: 'Error interno al consultar el DNI.'
        });
    }
};

/**
 * Propósito: Registrar los datos de contacto del tutor en la ficha del alumno identificado por DNI, bloqueando sobrescrituras si ya existe un correo cargado y enviando un correo automático de confirmación.
 * Quién la llama: Ruta pública `POST /api/tutores/registrar` desde `TutoresView.vue`.
 * Qué datos retorna: Respuesta HTTP JSON con `{ success: boolean, mensaje: string, correoEnviado?: boolean }`.
 */
const registrarDatosTutor = async (req, res) => {
    try {
        const {
            dni,
            apellido_tutor,
            nombre_tutor,
            telefono_tutor,
            email_tutor
        } = req.body;

        const dniLimpio = normalizarDni(dni);
        const emailLimpio = String(email_tutor || '').trim().toLowerCase();
        const apellidoLimpio = String(apellido_tutor || '').trim();
        const nombreLimpio = String(nombre_tutor || '').trim();
        const telefonoLimpio = String(telefono_tutor || '').trim();

        if (!dniLimpio || !apellidoLimpio || !nombreLimpio || !telefonoLimpio || !emailLimpio) {
            return res.status(400).json({
                success: false,
                mensaje: 'Todos los campos son obligatorios.'
            });
        }

        const regexEmail = /^[^\s@]+@[^\s@]+\.[^\s@]+$/;
        if (!regexEmail.test(emailLimpio)) {
            return res.status(400).json({
                success: false,
                mensaje: 'El formato del correo electrónico no es válido.'
            });
        }

        const alumno = await Usuario.findOne({
            where: {
                dni: dniLimpio,
                rol_id: 3
            }
        });

        if (!alumno) {
            return res.status(404).json({
                success: false,
                mensaje: 'No se encontró ningún alumno registrado con ese DNI.'
            });
        }

        // Regla antisabotaje: no permitir pisar un correo de tutor ya registrado desde la página pública
        if (alumno.email_tutor && alumno.email_tutor.trim() !== '') {
            return res.status(409).json({
                success: false,
                mensaje: 'Este alumno ya tiene un correo de tutor registrado. Si necesitás modificarlo, solicitalo a un docente o auxiliar.'
            });
        }

        await alumno.update({
            apellido_tutor: apellidoLimpio,
            nombre_tutor: nombreLimpio,
            telefono_tutor: telefonoLimpio,
            email_tutor: emailLimpio
        });

        // Enviar correo de confirmación inmediata al tutor
        const resultadoCorreo = await enviarCorreoConfirmacionTutor(
            emailLimpio,
            nombreLimpio,
            apellidoLimpio,
            alumno.nombre,
            alumno.apellido
        );

        return res.json({
            success: true,
            correoEnviado: resultadoCorreo.success,
            mensaje: resultadoCorreo.success
                ? '¡Datos registrados con éxito! Te enviamos un correo de confirmación a tu casilla.'
                : 'Datos registrados con éxito, pero hubo un inconveniente al enviar el correo de confirmación.'
        });
    } catch (error) {
        console.error('[TUTOR CONTROLLER] Error al registrar datos del tutor:', error);
        return res.status(500).json({
            success: false,
            mensaje: 'Error interno al guardar los datos del tutor.'
        });
    }
};

module.exports = {
    buscarAlumnoPorDni,
    registrarDatosTutor
};