const nodemailer = require('nodemailer');

/**
 * email.service.js
 * Propósito: Gestionar la configuración del transporte SMTP en modo Pool controlado y el envío transaccional de notificaciones institucionales del sistema GEPRES, optimizado para evitar penalizaciones antispam y bloqueos de IP en ráfagas masivas.
 * Alimentado por: Las variables de entorno de configuración (.env) y los controladores del backend (ej: usuario.controller.js, tutor.controller.js).
 * Datos que retorna: Objeto modular con las funciones de envío de correos que devuelven promesas con el estado y metadatos del despacho.
 */

const transporter = nodemailer.createTransport({
    pool: true,
    maxConnections: 5,
    maxMessages: 100,
    rateDelta: 1000,
    rateLimit: 5,
    host: process.env.EMAIL_HOST || 'smtp.gmail.com',
    port: Number(process.env.EMAIL_PORT) || 465,
    secure: true,
    auth: {
        user: process.env.EMAIL_USER || 'gepresbot.edu@gmail.com',
        pass: process.env.EMAIL_PASS || 'clave_no_configurada'
    }
});

/**
 * Propósito: Enviar un correo electrónico institucional de bienvenida y notificación de habilitación de cuenta a un nuevo usuario (Alumno o Docente), informándole sus credenciales iniciales en formato dual (HTML + Texto plano) y con cabeceras RFC de automatización antispam.
 * Quién la llama: Invocada por la función `aprobarSolicitud` en el archivo `usuario.controller.js` inmediatamente después de cambiar el estado del usuario a activo en la base de datos.
 * Qué datos retorna: Objeto JSON con la estructura `{ success: boolean, mensaje: string, error?: any }`.
 */
const enviarCorreoAprobacion = async (emailDestino, nombre, apellido, rolNombre, passwordTemporal) => {
    try {
        const remitente = process.env.EMAIL_USER || 'gepresbot.edu@gmail.com';
        
        const contenidoTextoPlano = `
GEPRES - PLATAFORMA DE GESTIÓN DE PROYECTOS ESCOLARES
---------------------------------------------------------------------

¡Hola, ${nombre} ${apellido}!

Te informamos que tu solicitud de registro con el perfil de ${rolNombre} ha sido revisada y APROBADA por la administración escolar.

A partir de este momento ya puedes ingresar a la plataforma utilizando tu correo electrónico y la siguiente contraseña temporal de acceso:

Contraseña temporal: ${passwordTemporal}

* Por motivos de seguridad, te recomendamos dirigirte a la sección "Mi Perfil" y cambiar esta contraseña luego de iniciar sesión por primera vez.

---------------------------------------------------------------------
Este es un mensaje automático enviado por el sistema GEPRES.
Por favor, no respondas directamente a esta dirección de correo.
        `.trim();

        const contenidoHtml = `
            <div style="background-color: #0f1419; padding: 30px; font-family: 'Segoe UI', Tahoma, Geneva, Verdana, sans-serif; color: #ffffff; line-height: 1.6;">
                <div style="max-width: 600px; margin: 0 auto; background: #1a222b; border: 1px solid rgba(255, 255, 255, 0.1); border-radius: 12px; overflow: hidden; box-shadow: 0 8px 20px rgba(0,0,0,0.5);">
                    <div style="background-color: #141b22; padding: 20px 30px; border-bottom: 2px solid #56ccf2; text-align: center;">
                        <h1 style="color: #ffffff; margin: 0; font-size: 24px; letter-spacing: 1px;">GEPRES</h1>
                        <p style="color: #8ce0eb; margin: 5px 0 0 0; font-size: 14px; font-weight: 600;">PLATAFORMA DE GESTIÓN DE PROYECTOS ESCOLARES</p>
                    </div>
                    <div style="padding: 30px;">
                        <h2 style="color: #ffffff; font-size: 20px; margin-top: 0;">¡Hola, ${nombre} ${apellido}!</h2>
                        <p style="color: #d1d5db; font-size: 16px;">
                            Te informamos que tu solicitud de registro con el perfil de <strong style="color: #56ccf2;">${rolNombre}</strong> ha sido revisada y <strong style="color: #23d160;">APROBADA</strong> por la administración escolar.
                        </p>
                        <p style="color: #d1d5db; font-size: 16px;">
                            A partir de este momento ya puedes ingresar a la plataforma utilizando tu correo electrónico y la contraseña inicial asignada para tu cuenta:
                        </p>
                        <div style="background-color: #0f1419; border: 1px dashed #56ccf2; border-radius: 8px; padding: 15px 20px; margin: 25px 0; text-align: center;">
                            <p style="margin: 0; color: #9ca3af; font-size: 14px;">Tu contraseña temporal de acceso:</p>
                            <p style="margin: 8px 0 0 0; color: #ffdd57; font-size: 20px; font-weight: bold; letter-spacing: 1.5px;">${passwordTemporal}</p>
                        </div>
                        <p style="color: #9ca3af; font-size: 14px; font-style: italic;">
                            * Por motivos de seguridad, te recomendamos dirigirte a la sección "Mi Perfil" y cambiar esta contraseña luego de iniciar sesión por primera vez.
                        </p>
                    </div>
                    <div style="background-color: #141b22; padding: 15px 30px; border-top: 1px solid rgba(255, 255, 255, 0.08); text-align: center; font-size: 12px; color: #6b7280;">
                        <p style="margin: 0;">Este es un mensaje automático enviado por el sistema GEPRES.</p>
                        <p style="margin: 4px 0 0 0;">Por favor, no respondas directamente a esta dirección de correo.</p>
                    </div>
                </div>
            </div>
        `;

        const opcionesCorreo = {
            from: `"GEPRES Notificaciones" <${remitente}>`,
            to: emailDestino,
            replyTo: remitente,
            subject: '¡Tu cuenta en GEPRES ha sido habilitada!',
            text: contenidoTextoPlano,
            html: contenidoHtml,
            headers: {
                'X-Priority': '3',
                'X-Mailer': 'GEPRES School Management System',
                'Auto-Submitted': 'auto-generated',
                'X-Auto-Response-Suppress': 'All'
            }
        };

        const info = await transporter.sendMail(opcionesCorreo);
        console.log(`[EMAIL SERVICE] Correo de aprobación enviado con éxito a ${emailDestino}. MessageID: ${info.messageId}`);
        
        return { 
            success: true, 
            mensaje: 'Notificación enviada al correo del usuario.' 
        };

    } catch (error) {
        console.error(`[EMAIL SERVICE - ERROR CRÍTICO SMTP] Falla de conexión o envío al intentar notificar a ${emailDestino}. Detalles completos del fallo:`, error);
        
        return { 
            success: false, 
            mensaje: 'La cuenta fue aprobada en el sistema, pero el envío del correo de notificación falló (revisar consola para detalles de firewall o SMTP).',
            error: error.code || error.message
        };
    }
};

/**
 * Propósito: Enviar un correo electrónico de confirmación inmediata al padre/tutor cuando registra su dirección desde el formulario público, validando que las notificaciones institucionales de la EET N° 24 lleguen correctamente sin caer en spam.
 * Quién la llama: Función `registrarDatosTutor` en `src/controllers/tutor.controller.js`.
 * Qué datos retorna: Objeto JSON `{ success: boolean, mensaje: string, error?: any }`.
 */
const enviarCorreoConfirmacionTutor = async (emailDestino, nombreTutor, apellidoTutor, nombreAlumno, apellidoAlumno) => {
    try {
        const remitente = process.env.EMAIL_USER || 'gepresbot.edu@gmail.com';

        const contenidoTextoPlano = `
EET N° 24 "SIMÓN DE IRIONDO" - NOTIFICACIONES A TUTORES
---------------------------------------------------------------------

Estimado/a ${nombreTutor} ${apellidoTutor}:

Le confirmamos que su dirección de correo electrónico ha sido registrada correctamente en el sistema de seguimiento escolar de la EET N° 24 "Simón de Iriondo" como tutor/a responsable del alumno/a:

Alumno/a: ${apellidoAlumno}, ${nombreAlumno}

A partir de ahora recibirá en esta casilla las notificaciones institucionales sobre calificaciones y seguimiento docente.

Si usted no realizó este registro o necesita modificar algún dato, por favor comuníquese con la preceptora o docente a cargo.

---------------------------------------------------------------------
Este es un mensaje automático enviado por el sistema de notificaciones de la EET N° 24 "Simón de Iriondo".
Por favor, no responda directamente a esta dirección de correo.
        `.trim();

        const contenidoHtml = `
            <div style="background-color: #f4f6f9; padding: 30px 15px; font-family: 'Segoe UI', Tahoma, Geneva, Verdana, sans-serif; color: #1e293b; line-height: 1.6;">
                <div style="max-width: 600px; margin: 0 auto; background: #ffffff; border: 1px solid #e2e8f0; border-radius: 12px; overflow: hidden; box-shadow: 0 4px 12px rgba(0,0,0,0.06);">
                    <div style="background-color: #1e3a8a; padding: 22px 30px; text-align: center;">
                        <h1 style="color: #ffffff; margin: 0; font-size: 20px;">EET N° 24 "Simón de Iriondo"</h1>
                        <p style="color: #bfdbfe; margin: 5px 0 0 0; font-size: 13px; font-weight: 600;">SISTEMA DE NOTIFICACIONES A TUTORES</p>
                    </div>
                    <div style="padding: 28px 30px;">
                        <h2 style="color: #0f172a; font-size: 18px; margin-top: 0;">Estimado/a ${nombreTutor} ${apellidoTutor}:</h2>
                        <p style="color: #334155; font-size: 15px;">
                            Le confirmamos que su dirección de correo electrónico ha sido <strong>registrada correctamente</strong> en el sistema de seguimiento escolar como tutor/a responsable de:
                        </p>
                        <div style="background-color: #eff6ff; border: 1px solid #93c5fd; border-radius: 8px; padding: 14px 18px; margin: 20px 0; text-align: center;">
                            <p style="margin: 0; color: #475569; font-size: 13px;">Estudiante vinculado/a:</p>
                            <p style="margin: 6px 0 0 0; color: #1e3a8a; font-size: 18px; font-weight: bold;">${apellidoAlumno}, ${nombreAlumno}</p>
                        </div>
                        <p style="color: #334155; font-size: 15px;">
                            A partir de ahora recibirá en esta casilla las notificaciones institucionales sobre calificaciones y seguimiento docente.
                        </p>
                        <p style="color: #64748b; font-size: 13px; font-style: italic; margin-top: 20px;">
                            Si usted no realizó este registro o necesita modificar algún dato, por favor comuníquese con la preceptora o docente a cargo.
                        </p>
                    </div>
                    <div style="background-color: #f8fafc; padding: 15px 30px; border-top: 1px solid #e2e8f0; text-align: center; font-size: 12px; color: #64748b;">
                        <p style="margin: 0;">Este es un mensaje automático de la EET N° 24 "Simón de Iriondo".</p>
                        <p style="margin: 4px 0 0 0;">Por favor, no responda directamente a esta dirección de correo.</p>
                    </div>
                </div>
            </div>
        `;

        const opcionesCorreo = {
            from: `"EET 24 - Notificaciones" <${remitente}>`,
            to: emailDestino,
            replyTo: remitente,
            subject: 'Confirmación de registro de correo - EET N° 24 Simón de Iriondo',
            text: contenidoTextoPlano,
            html: contenidoHtml,
            headers: {
                'X-Priority': '3',
                'X-Mailer': 'GEPRES School Management System',
                'Auto-Submitted': 'auto-generated',
                'X-Auto-Response-Suppress': 'All'
            }
        };

        const info = await transporter.sendMail(opcionesCorreo);
        console.log(`[EMAIL SERVICE] Confirmación de tutor enviada a ${emailDestino}. MessageID: ${info.messageId}`);

        return {
            success: true,
            mensaje: 'Correo de confirmación enviado correctamente.'
        };
    } catch (error) {
        console.error(`[EMAIL SERVICE - ERROR SMTP TUTOR] Fallo al enviar confirmación a ${emailDestino}:`, error);
        return {
            success: false,
            mensaje: 'Los datos se guardaron, pero no se pudo enviar el correo de confirmación.',
            error: error.code || error.message
        };
    }
};

module.exports = {
    enviarCorreoAprobacion,
    enviarCorreoConfirmacionTutor
};