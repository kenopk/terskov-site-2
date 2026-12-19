// Реестр временных моделей проектов: slug → функция сборки (возвращает Model из pcb-kit.mjs).
import { flightController } from './flight-controller.mjs';
import { esp32Drivers } from './esp32-drivers.mjs';
import { fingerprintLogin } from './fingerprint-login.mjs';
import { ter1 } from './ter-1.mjs';
import { cardAccess } from './card-access.mjs';
import { bsyncFirmware } from './bsync-firmware.mjs';
import { qtCircuitSimulator } from './qt-circuit-simulator.mjs';

export const BUILDERS = {
  'flight-controller': flightController,
  'esp32-drivers': esp32Drivers,
  'fingerprint-login': fingerprintLogin,
  'ter-1': ter1,
  'card-access': cardAccess,
  'bsync-firmware': bsyncFirmware,
  'qt-circuit-simulator': qtCircuitSimulator,
};
