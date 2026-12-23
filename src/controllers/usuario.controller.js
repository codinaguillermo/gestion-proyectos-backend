const { Usuario, Rol, Escuela, Especialidad, Proyecto, sequelize } = require('../models');
const { Op } = require('sequelize');
const { enviarCorreoAprobacion } = require('../services/email.service');

/**
 * Propósito: Crear un nuevo usuario gestionando transacciones para la relación con escuelas y reglas por rol.
 * Quién la llama: Invocada por POST /api/usuarios desde usuario.routes.js.
 * Retorna: Objeto JSON con el nuevo usuario o error 400/500.
 */
const crearUsuario = async (req, res) => {
    const t = await sequelize.transaction();
    try {
        const { nombre, apellido, email, password, rol_id, curso, division, telefono, especialidad_id } = req.body;
        let { escuelas_ids } = req.body;

        if (!nombre || !apellido || !email || !password || !rol_id) {
            return res.status(400).json({ error: 'Faltan datos obligatorios' });
        }

        // Si no se envían escuelas_ids desde el frontend, asignamos por defecto la primera escuela registrada
        if (!escuelas_ids || (Array.isArray(escuelas_ids) && escuelas_ids.length === 0)) {
            const primeraEscuela = await Escuela.findOne({ order: [['id', 'ASC']], transaction: t });
            if (!primeraEscuela) {
                await t.rollback();
                return res.status(400).json({ error: 'No hay escuelas registradas en el sistema para asociar al usuario.' });
            }
            escuelas_ids = [primeraEscuela.id];
        }

        // Regla de Alumnos (Rol 3)
        if (Number(rol_id) === 3) {
            if (!curso || !division) {
                return res.status(400).json({ error: 'Curso y división son obligatorios para alumnos.' });
            }
        }

        const existe = await Usuario.findOne({ where: { email } });
        if (existe) {
            await t.rollback();
            return res.status(400).json({ error: 'El email ya está registrado' });
        }

        const nuevoUsuario = await Usuario.create({
            nombre,
            apellido,
            email,
            password_hash: password,
            rol_id,
            especialidad_id: Number(rol_id) === 3 ? (especialidad_id || 1) : 1,
            curso: Number(rol_id) === 3 ? curso : null,
            division: Number(rol_id) === 3 ? division : null,
            telefono
        }, { transaction: t });

        await nuevoUsuario.setEscuelas(escuelas_ids, { transaction: t });

        await t.commit();
        return res.status(201).json(nuevoUsuario);

    } catch (error) {
        if (t) await t.rollback();
        console.error(error);
        return res.status(500).json({ error: 'Error al crear usuario' });
    }
};

/**
 * Propósito: Actualizar perfil de usuario gestionando lógica de permisos (los alumnos solo editan su propio perfil y únicamente un ADMIN puede asignar el rol ADMIN), cambio de contraseña y subida de avatar.
 * A quién alimenta (quién la llama): Invocada por PUT /api/usuarios/:id desde usuario.routes.js (pasa por Multer y AuthMiddleware).
 * Qué datos retorna: Objeto JSON con mensaje de éxito y nombre de archivo de avatar (HTTP 200), o error de permisos/validación/servidor (HTTP 403/404/500).
 */
const actualizarUsuario = async (req, res) => {
    const t = await sequelize.transaction();
    try {
        const usuarioLogueado = req.usuario; 
        const { id } = req.params; 
        const { nombre, apellido, email, password, rol_id, curso, division, telefono, activo, escuelas_ids , especialidad_id} = req.body;

        // Validación de permisos: Alumnos solo editan su propio perfil
        if (Number(usuarioLogueado.rol_id) === 3 && Number(usuarioLogueado.id) !== Number(id)) {
            await t.rollback();
            return res.status(403).json({ mensaje: "No tienes permiso para editar otros perfiles" });
        }

        // Validación de permisos: Solo un ADMIN (rol_id: 1) puede asignar el rol ADMIN
        if (Number(rol_id) === 1 && Number(usuarioLogueado.rol_id) !== 1) {
            await t.rollback();
            return res.status(403).json({ mensaje: "Solo un administrador puede asignar el rol ADMIN." });
        }

        const usuario = await Usuario.findByPk(id);
        if (!usuario) {
            await t.rollback();
            return res.status(404).json({ mensaje: "Usuario no encontrado" });
        }

        const finalRol = rol_id || usuario.rol_id;
        let datosAActualizar = { nombre, apellido, email, telefono };

        // Mantenemos lógica de Curso/División según rol
        if (Number(finalRol) === 3) {
            datosAActualizar.curso = curso;
            datosAActualizar.division = division;
            datosAActualizar.especialidad_id = especialidad_id || 1;
        } else {
            datosAActualizar.curso = null;
            datosAActualizar.division = null;
            datosAActualizar.especialidad_id = 1; // <--- RESETEAR SI DEJA DE SER ALUMNO
        }

        // Solo Admin/Docente/Auxiliar cambia roles y estado activo
        if (Number(usuarioLogueado.rol_id) !== 3) {
            datosAActualizar.rol_id = rol_id;
            datosAActualizar.activo = activo;
        }

        // Manejo de Password: el hook del modelo hashea si cambia
        if (password && password.trim() !== "") {
            usuario.password_hash = password;
        }

        // --- NUEVA LÓGICA DE AVATAR ---
        // Si Multer subió un archivo, lo asignamos antes de guardar
        if (req.file) {
            datosAActualizar.avatar = req.file.filename;
        }

        Object.assign(usuario, datosAActualizar);
        await usuario.save({ transaction: t });

        // Actualización de escuelas asignadas
        if (escuelas_ids) {
            await usuario.setEscuelas(escuelas_ids, { transaction: t });
        }

        await t.commit();
        return res.json({ 
            mensaje: "Usuario actualizado correctamente",
            avatar: usuario.avatar // Enviamos el nombre del archivo para feedback del front
        });

    } catch (error) {
        if (t) await t.rollback();
        console.error(error);
        return res.status(500).json({ mensaje: "Error al actualizar usuario" });
    }
};

/**
 * Propósito: Obtener un perfil completo con sus relaciones (Escuelas, Rol) y el campo avatar.
 * Quién la llama: Invocada por GET /api/usuarios/:id desde usuario.routes.js.
 * Retorna: Objeto JSON del usuario o error 404.
 */
const obtenerUsuarioPorId = async (req, res) => {
    try {
        const { id } = req.params;
        const usuario = await Usuario.findByPk(id, {
            // Agregamos 'avatar' a los atributos recuperados
            attributes: ['id', 'nombre', 'apellido', 'email', 'rol_id', 'curso', 'division', 'telefono', 'activo', 'avatar', 'especialidad_id'],
            include: [
                { 
                    model: Escuela, 
                    as: 'escuelas',
                    attributes: ['id', 'nombre_corto', 'nombre_largo'],
                    through: { attributes: [] }
                },
                {
                    model: Rol,
                    attributes: ['nombre']
                }
            ]
        });

        if (!usuario) return res.status(404).json({ mensaje: "Usuario no encontrado" });
        return res.json(usuario);
    } catch (error) {
        console.error("Error al obtener usuario:", error);
        return res.status(500).json({ error: 'Error al obtener el perfil' });
    }
};

/**
 * Propósito: Obtener el listado de proyectos asignados a un usuario y mapear su escuela asociada.
 * Quién la llama: Invocada por GET /api/usuarios/:id/proyectos-asignados desde usuario.routes.js.
 * Retorna: Array de objetos con datos abreviados de los proyectos.
 */
const obtenerListadoProyectosUsuario = async (req, res) => {
    res.set('Cache-Control', 'no-store'); 
    
    console.log("-----------------------------------------");
    console.log("PETICIÓN RECIBIDA PARA ID:", req.params.id);
    try {
        const { id } = req.params;

        const proyectos = await Proyecto.findAll({
            include: [{
                model: Usuario,
                as: 'integrantes', 
                where: { id: id }, 
                attributes: [],    
                through: { attributes: [] } 
            }, {
                model: Escuela,
                as: 'escuela', // Forzamos el alias para asegurar el mapeo
                attributes: ['nombre_corto']
            }]
        });

        // Mapeo corregido: usamos el alias 'escuela' definido arriba
        const respuesta = proyectos.map(p => ({
            id: p.id,
            nombre: p.nombre,
            // Si el include funcionó, p.escuela DEBE existir.
            escuela: p.escuela ? p.escuela.nombre_corto : 'Error de asociación'
        }));

        console.log(`QA - Perfil ID: ${id} | Proyectos encontrados:`, respuesta.length);
        return res.json(respuesta);
    } catch (error) {
        console.error("❌ ERROR:", error);
        return res.status(500).json({ mensaje: "Error al obtener proyectos" });
    }
};

/**
 * Propósito: Listar usuarios con filtros avanzados de búsqueda. Se eliminó el filtro estricto por escuela para permitir búsquedas globales en el sistema, ya que GEPRES operará para una sola escuela.
 * A quién alimenta (quién la llama): Invocada por GET /api/usuarios desde usuario.routes.js (ej: al buscar miembros en ProyectoConfigView.vue).
 * Qué datos retorna: Array de objetos de usuarios ordenados alfabéticamente por apellido.
 */
const listarUsuarios = async (req, res) => {
    try {
        const { q, curso, division } = req.query;
        let filtro = {};

        // Filtro por términos de búsqueda (Nombre, Apellido, Email)
        if (q) {
            const searchTerms = q.trim();
            filtro[Op.or] = [
                { nombre: { [Op.substring]: searchTerms } },
                { apellido: { [Op.substring]: searchTerms } },
                { email: { [Op.substring]: searchTerms } },
                {
                    [Op.and]: sequelize.where(
                        sequelize.fn('concat', sequelize.col('usuario.nombre'), ' ', sequelize.col('usuario.apellido')),
                        { [Op.like]: `%${searchTerms}%` }
                    )
                },
                {
                    [Op.and]: sequelize.where(
                        sequelize.fn('concat', sequelize.col('usuario.apellido'), ' ', sequelize.col('usuario.nombre')),
                        { [Op.like]: `%${searchTerms}%` }
                    )
                }
            ];
        }

        if (curso) filtro.curso = curso;
        if (division) filtro.division = division;

        const usuarios = await Usuario.findAll({
            where: filtro,
            // Agregamos 'avatar' para que el listado pueda mostrar miniaturas
            attributes: ['id', 'nombre', 'apellido', 'email', 'rol_id', 'curso', 'division', 'telefono', 'activo', 'avatar', 'especialidad_id', 'pendiente'],
            include: [
                { model: Rol, attributes: ['nombre'] },
                { 
                    model: Escuela, 
                    as: 'escuelas', 
                    attributes: ['id', 'nombre_corto', 'nombre_largo'],
                    through: { attributes: [] }
                }
            ],
            order: [['apellido', 'ASC']]
        });
        
        return res.json(usuarios);
    } catch (error) {
        console.error("Error detallado en listar usuarios:", error);
        return res.status(500).json({ error: 'Error al obtener usuarios' });
    }
};

/**
 * Propósito: Resetear a cero el contador de mensajes sin leer de un usuario específico.
 * Alimenta a: Invocado por la ruta PUT /api/usuarios/reset-mensajes cuando el usuario entra al listado de mensajería.
 * Datos retorna: Objeto JSON confirmando la actualización con success true.
 */
const resetearMensajesSinLeer = async (req, res) => {
    try {
        const usuarioId = req.usuario.id; // Extraído del token de sesión por el middleware

        await Usuario.update(
            { mensajes_sin_leer: 0 },
            { where: { id: usuarioId } }
        );

        return res.status(200).json({
            success: true,
            mensaje: "Contador de mensajes reiniciado a cero."
        });
    } catch (error) {
        console.error("Error en resetearMensajesSinLeer:", error);
        return res.status(500).json({
            success: false,
            mensaje: "Error al actualizar el contador de mensajes."
        });
    }
};

/**
 * Propósito: Obtener el listado de todos los usuarios que han solicitado cuenta y están marcados en espera de aprobación.
 * Quién la llama: Invocada por GET /api/usuarios/pendientes desde usuario.routes.js (accesible solo por personal habilitado).
 * Retorna: Array de objetos que representan solicitudes de cuenta pendientes, incluyendo los datos del rol solicitado.
 */
const obtenerPendientes = async (req, res) => {
    try {
        const pendientes = await Usuario.findAll({
            where: { pendiente: true },
            attributes: ['id', 'nombre', 'apellido', 'email', 'telefono', 'rol_id', 'created_at'],
            include: [
                { model: Rol, attributes: ['nombre'] }
            ],
            order: [['created_at', 'DESC']]
        });

        return res.json(pendientes);
    } catch (error) {
        console.error("Error al obtener solicitudes pendientes:", error);
        return res.status(500).json({ error: 'Error al recuperar la lista de solicitudes pendientes' });
    }
};

/**
 * Propósito: Aprobar una solicitud de cuenta de un nuevo usuario, cambiándola a estado activo, quitando la marca de pendiente, asignando una contraseña inicial y despachando un correo de notificación institucional de bienvenida.
 * Quién la llama: Invocada por PUT /api/usuarios/:id/aprobar desde la nueva interfaz de gestión de solicitudes pendientes en el Frontend.
 * Retorna: Objeto JSON confirmando la aprobación del acceso para el usuario con éxito, adjuntando el estado de envío del correo.
 */
const aprobarSolicitud = async (req, res) => {
    try {
        const usuarioLogueado = req.usuario;
        const { id } = req.params;
        const { password } = req.body; // El docente/admin puede optar por pasar una clave o usar una genérica

        // Seguridad: Alumnos jamás pueden aprobar cuentas
        if (Number(usuarioLogueado.rol_id) === 3) {
            return res.status(403).json({ mensaje: "No tienes permisos para aprobar solicitudes de cuenta." });
        }

        const usuario = await Usuario.findByPk(id, {
            include: [{ model: Rol, attributes: ['nombre'] }]
        });
        
        if (!usuario) {
            return res.status(404).json({ mensaje: "La solicitud de usuario especificada no se encuentra en el servidor." });
        }

        const passwordTemporal = password && password.trim() !== "" ? password.trim() : 'Gepres1234*';

        // Se quita el estado pendiente, se activa el acceso, y se setea la contraseña temporal
        usuario.pendiente = false;
        usuario.activo = true;
        usuario.password_hash = passwordTemporal;

        await usuario.save();

        // Disparamos el envío de correo de bienvenida al usuario aprobado
        const nombreRol = usuario.rol ? usuario.rol.nombre : (Number(usuario.rol_id) === 2 ? 'Docente' : 'Alumno');
        const resultadoEmail = await enviarCorreoAprobacion(
            usuario.email,
            usuario.nombre,
            usuario.apellido,
            nombreRol,
            passwordTemporal
        );

        // Construimos el mensaje de retorno según el resultado de la mensajería
        let mensajeFinal = `La cuenta de ${usuario.nombre} ${usuario.apellido} ha sido aprobada y habilitada con éxito.`;
        if (!resultadoEmail.success) {
            // Agregamos este log para cazar el error crudo en la consola de Debian
            console.error(`[SMTP ERROR] Falla al enviar correo a ${usuario.email}. Detalle del servicio:`, resultadoEmail);
            mensajeFinal += ` (Nota: ${resultadoEmail.mensaje})`;
        } else {
            mensajeFinal += ` Se ha enviado una notificación a ${usuario.email}.`;
        }

        return res.json({
            success: true,
            emailEnviado: resultadoEmail.success,
            mensaje: mensajeFinal
        });
    } catch (error) {
        console.error("Error en aprobarSolicitud:", error);
        return res.status(500).json({ error: "Ocurrió un error al intentar aprobar la cuenta solicitada." });
    }
};

// CORREGIDO: Exportamos explícitamente los nuevos métodos para que la ruta de Express los conecte con seguridad
module.exports = { 
    crearUsuario, 
    listarUsuarios, 
    actualizarUsuario, 
    obtenerUsuarioPorId,
    obtenerListadoProyectosUsuario,
    resetearMensajesSinLeer,
    obtenerPendientes,
    aprobarSolicitud
};