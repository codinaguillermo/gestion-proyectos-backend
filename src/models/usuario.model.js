const { DataTypes } = require('sequelize');
const { sequelize } = require('../config/db');
const bcrypt = require('bcrypt');

/**
 * usuario.model.js
 * Propósito: Definir la estructura de la entidad de usuarios en la base de datos (con soporte para borrado lógico, hashing de contraseñas, datos de contacto de tutores, DNI y gestión de estados de aprobación/actividad).
 * Alimentado por: Sequelize ORM y cargado en el inicio de la app / relaciones del backend.
 * Datos que retorna: Instancia del modelo Sequelize 'usuario'.
 */
const Usuario = sequelize.define('usuario', {
  nombre: { type: DataTypes.STRING, allowNull: false },
  apellido: { type: DataTypes.STRING, allowNull: false },
  dni: { type: DataTypes.STRING(20), allowNull: true, unique: true },
  email: { type: DataTypes.STRING, allowNull: false, unique: true },
  password_hash: { type: DataTypes.STRING, allowNull: false },
  rol_id: { type: DataTypes.INTEGER, allowNull: false },
  // Relación con la especialidad técnica
  especialidad_id: { 
    type: DataTypes.INTEGER, 
    allowNull: true,
    defaultValue: 1 // Asumiendo que el ID 1 será "Ninguna" o "No definida"
  },
  // Campo para la foto de perfil
  avatar: { type: DataTypes.STRING, allowNull: true }, 

  curso: { type: DataTypes.STRING },
  division: { type: DataTypes.STRING },
  telefono: { type: DataTypes.STRING },

  // Datos de contacto del tutor (para alumnos)
  email_tutor: { type: DataTypes.STRING(255), allowNull: true },
  nombre_tutor: { type: DataTypes.STRING(255), allowNull: true },
  apellido_tutor: { type: DataTypes.STRING(255), allowNull: true },
  telefono_tutor: { type: DataTypes.STRING(50), allowNull: true },

  activo: { type: DataTypes.BOOLEAN, defaultValue: true },
  
  // Campo para auditar solicitudes de creación de cuenta en espera de aprobación
  pendiente: { 
    type: DataTypes.BOOLEAN, 
    allowNull: false, 
    defaultValue: false 
  },
  
  // Campo para el contador de burbuja estilo Facebook
  mensajes_sin_leer: { 
    type: DataTypes.INTEGER, 
    allowNull: false, 
    defaultValue: 0 
  }
}, 
{
  tableName: 'usuarios',
  timestamps: true,
  paranoid: true,
  createdAt: 'created_at',
  updatedAt: 'updated_at',
  deletedAt: 'deleted_at',
  
  hooks: {
    beforeCreate: async (usuario) => {
      if (usuario.password_hash) {
        const salt = await bcrypt.genSalt(10);
        usuario.password_hash = await bcrypt.hash(usuario.password_hash, salt);
      }
    },
    beforeUpdate: async (usuario) => {
      if (usuario.changed('password_hash')) {
        const salt = await bcrypt.genSalt(10);
        usuario.password_hash = await bcrypt.hash(usuario.password_hash, salt);
      }
    }
  }
});

module.exports = Usuario;