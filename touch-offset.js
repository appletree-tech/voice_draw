(() => {
  "use strict";

  const TOUCH_OFFSET_Y = 60;
  const originalAddEventListener = EventTarget.prototype.addEventListener;

  EventTarget.prototype.addEventListener = function(type, listener, options) {
    const isStagePointerHandler = this?.id === "stage" &&
      (type === "pointerdown" || type === "pointermove") &&
      typeof listener === "function";

    if (!isStagePointerHandler) {
      return originalAddEventListener.call(this, type, listener, options);
    }

    const wrappedListener = function(event) {
      if (event.pointerType !== "touch") {
        return listener.call(this, event);
      }

      const shiftedEvent = new Proxy(event, {
        get(target, property) {
          if (property === "clientY") return target.clientY - TOUCH_OFFSET_Y;
          const value = Reflect.get(target, property, target);
          return typeof value === "function" ? value.bind(target) : value;
        }
      });

      return listener.call(this, shiftedEvent);
    };

    return originalAddEventListener.call(this, type, wrappedListener, options);
  };
})();
