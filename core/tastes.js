// 맛마다 따로 쓰는 이름 공간. 맛 폴더의 스크립트는 자기 공간에만 적으므로 서로 영향을 주지 않는다.
(function () {
  'use strict';
  const shared = window.XP;
  shared.tastes = {};
  // openTaste('mild') 뒤에 읽는 스크립트는 순한맛 공간에 들어간다. 인자 없이 부르면 공용 공간으로 돌아온다.
  window.openTaste = (id) => {
    window.XP = id ? (shared.tastes[id] = Object.create(shared)) : shared;
  };
})();
