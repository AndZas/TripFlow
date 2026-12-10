const statusMessage = document.getElementById("boot-status");
const timeout = setTimeout(() => {
  statusMessage.textContent = "Кабинет загружается дольше обычного. Можно обновить страницу.";
}, 12000);

import("./portal.js").catch((error) => {
  statusMessage.textContent = "Не удалось открыть кабинет TripFlow. Попробуйте обновить страницу.";
  console.error("TripFlow portal failed to start", error);
}).finally(() => clearTimeout(timeout));
