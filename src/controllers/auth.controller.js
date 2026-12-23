const { Usuario, Escuela, Rol } = require('../models');
const jwt = require('jsonwebtoken');
const bcrypt = require('bcrypt');

/**
 * Propósito: Registrar una solicitud de nueva cuenta validando dinámicamente contra la tabla de roles que el rol solicitado exista y no corresponda a ADMIN (id: 1). Inserta el registro en estado inactivo y pendiente de revisión, capturando datos académicos si corresponde al perfil de alumno (rol_id: 3), y asigna automáticamente la única escuela del sistema.
 * Quién la llama: Invocada por POST /api/auth/solicitar-cuenta desde la vista de solicitud en el Frontend (SolicitudCuentaView.vue).
 * Qué datos retorna: Objeto JSON con el mensaje de confirmación de solicitud procesada (HTTP 201) o el detalle del error de validación/servidor (HTTP 400/500).
 */
const solicitarCuenta = async (req, res) => {
    try {
        const { nombre, apellido, email, telefono, rol_id, curso, division, especialidad_id, recaptchaToken } = req.body;

        if (!nombre || !apellido || !email || !telefono || !rol_id) {
            return res.status(400).json({ error: 'Faltan datos', mensaje: 'Nombre, apellido, email, teléfono y tipo de usuario son obligatorios.' });
        }

        if (!recaptchaToken) {
            return res.status(400).json({ error: 'Falta verificación', mensaje: 'Debes confirmar que no eres un robot.' });
        }

        const secretKey = process.env.RECAPTCHA_SECRET_KEY;
        const verifyUrl = `https://www.google.com/recaptcha/api/siteverify?secret=${secretKey}&response=${recaptchaToken}`;
        
        const recaptchaRes = await fetch(verifyUrl, { method: 'POST' });
        const recaptchaData = await recaptchaRes.json();

        if (!recaptchaData.success) {
            return res.status(400).json({ error: 'Captcha inválido', mensaje: 'La verificación de seguridad falló. Por favor, intenta de nuevo.' });
        }

        const rolNum = Number(rol_id);
        if (rolNum === 1) {
            return res.status(400).json({ error: 'Rol inválido', mensaje: 'El tipo de cuenta solicitado no es válido para autogestión.' });
        }

        const rolValido = await Rol.findByPk(rolNum);
        if (!rolValido) {
            return res.status(400).json({ error: 'Rol inválido', mensaje: 'El tipo de cuenta solicitado no existe en el sistema.' });
        }

        if (rolNum === 3) {
            if (!curso || !division || !especialidad_id) {
                return res.status(400).json({ error: 'Faltan datos académicos', mensaje: 'Curso, división y especialidad son obligatorios para las cuentas de alumno.' });
            }
        }

        const existeUsuario = await Usuario.findOne({ where: { email } });
        if (existeUsuario) {
            return res.status(400).json({ error: 'Email duplicado', mensaje: 'El correo electrónico ya se encuentra registrado en el sistema.' });
        }

        const nuevoUsuario = await Usuario.create({
            nombre,
            apellido,
            email,
            telefono,
            rol_id: rolNum,
            password_hash: 'SOLICITUD_PENDIENTE_2026', 
            activo: false,
            pendiente: true,
            especialidad_id: rolNum === 3 ? Number(especialidad_id) : 1, 
            curso: rolNum === 3 ? curso : null,
            division: rolNum === 3 ? division : null,
            mensajes_sin_leer: 0
        });

        const escuelaUnica = await Escuela.findOne();
        if (escuelaUnica) {
            await nuevoUsuario.setEscuelas([escuelaUnica.id]);
        }

        return res.status(201).json({
            success: true,
            mensaje: 'Solicitud enviada con éxito. Tu cuenta fue creada en estado inactivo y deberá ser habilitada por un administrador.'
        });

    } catch (error) {
        console.error("Error en solicitarCuenta:", error);
        return res.status(500).json({ error: 'Error interno', mensaje: 'No se pudo procesar la solicitud de cuenta en el servidor.' });
    }
};

/**
 * Propósito: Autenticar las credenciales del usuario, verificar si su cuenta está habilitada, generar el token JWT firmado y proveer los datos de sesión junto al contador en tiempo real de solicitudes pendientes si quien ingresa es personal administrativo (1), docente (2) o auxiliar docente (4).
 * Quién la llama: Invocada por POST /api/auth/login desde el formulario de acceso del Frontend.
 * Qué datos retorna: Objeto JSON con el mensaje de éxito, el string del token JWT y el sub-objeto 'usuario' enriquecido para Pinia (incluye rol, avatar, mensajes sin leer, solicitudes pendientes y la primera escuela del sistema).
 */
const login = async (req, res) => {
    try {
        const { email, password } = req.body;

        if (!email || !password) {
            return res.status(400).json({ error: 'Faltan datos', mensaje: 'Email y password obligatorios' });
        }

        const usuario = await Usuario.findOne({ where: { email } });

        if (!usuario) {
            return res.status(401).json({ error: 'Credenciales inválidas' }); 
        }

        if (!usuario.activo) {
            return res.status(403).json({ 
                error: 'Cuenta inactiva', 
                mensaje: 'Tu cuenta se encuentra inactiva o en proceso de revisión por parte de la administración.' 
            });
        }

        const passwordValida = await bcrypt.compare(password, usuario.password_hash);
        
        if (!passwordValida) {
            return res.status(401).json({ error: 'Credenciales inválidas' });
        }

        // Traemos el primer registro de la tabla escuelas para asignarlo por defecto en la sesión
        const escuelaUnica = await Escuela.findOne();

        let solicitudesPendientes = 0;
        if (usuario.rol_id === 1 || usuario.rol_id === 2 || usuario.rol_id === 4) {
            solicitudesPendientes = await Usuario.count({
                where: { pendiente: true }
            });
        }

        const token = jwt.sign(
            { 
                id: usuario.id, 
                nombre: usuario.nombre, 
                rol_id: usuario.rol_id 
            },
            process.env.JWT_SECRET, 
            { expiresIn: '8h' } 
        );

        return res.json({
            mensaje: 'Login exitoso',
            token: token,
            usuario: {
                id: usuario.id,
                nombre: usuario.nombre,
                rol_id: usuario.rol_id,
                avatar: usuario.avatar,
                mensajes_sin_leer: usuario.mensajes_sin_leer,
                solicitudes_pendientes: solicitudesPendientes,
                escuelas: escuelaUnica ? [escuelaUnica] : []
            }
        });

    } catch (error) {
        console.error("Error en login:", error);
        return res.status(500).json({ error: 'Error en el servidor' });
    }
};

module.exports = { login, solicitarCuenta };