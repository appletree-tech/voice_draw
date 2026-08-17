(() => {
  "use strict";

  const removeCircleCourse = () => {
    document.querySelector('[data-course="ㅇ"]')?.remove();
  };

  removeCircleCourse();
  requestAnimationFrame(removeCircleCourse);
})();
