const paths = {
  palette: 'M12 3a9 9 0 1 0 0 18c4 0-1-5 3-5h2a5 5 0 0 0 4-5c0-4-4-8-9-8ZM7 12h.3M10 8h.3M15 8h.3M17 12h.3',
  bin: 'M3 6H21M9 6V3H15V6M5 6L6 21H18L19 6M10 10V17M14 10V17',
  home: 'M3 10 12 3 21 10V21H15V14H9V21H3Z',
  world: 'M22 12A10 10 0 1 1 2 12 10 10 0 1 1 22 12M2 12H22M12 2Q4 12 12 22Q20 12 12 2',
  box: 'M3 4H21V9H3ZM5 9V20H19V9M10 13H14',
  upload: 'M12 16V3M6 9 12 3 18 9M4 15V21H20V15',
  download: 'M12 3V16M6 10 12 16 18 10M4 16V21H20V16',
  book: 'M12 6Q7 3 2 5V20Q7 18 12 21Q17 18 22 20V5Q17 3 12 6V21',
  panel: 'M3 4H21V20H3ZM9 4V20',
  search: 'M17 10A7 7 0 1 1 3 10 7 7 0 1 1 17 10M15 15 21 21',
  plus: 'M5 12H19M12 5V19',
  minus: 'M5 12H19',
  close: 'M6 6 18 18M6 18 18 6',
  undo: 'M9 4 3 10 9 16M4 10H14Q21 10 21 19',
  redo: 'M15 4 21 10 15 16M20 10H10Q3 10 3 19',
  history: 'M3 4V10H9M3 10A9 9 0 1 1 4 17M12 7V12L16 15',
  fit: 'M3 9V3H9M15 3H21V9M21 15V21H15M9 21H3V15',
  link: 'M2 4H8V10H2ZM16 14H22V20H16ZM8 7H12V17H16',
  picture: 'M3 4H21V20H3ZM3 17L9 11L14 16L17 13L21 17M16 8a1.5 1.5 0 1 0 .01 0',
  compass: 'M22 12A10 10 0 1 1 2 12 10 10 0 1 1 22 12M16 8 10 10 8 16 14 14Z',
  chevron: 'M5 9 12 16 19 9',
  up: 'M6 10 12 4 18 10M12 4V20',
  swap: 'M4 8H19M15 4 19 8 15 12M20 16H5M9 12 5 16 9 20',
  more: 'M5 11v2M12 11v2M19 11v2',
  chat: 'M4 5h16v11H9l-5 4z'
}

export function icon(name) {
  const svg = document.createElementNS('http://www.w3.org/2000/svg', 'svg')
  const path = document.createElementNS(svg.namespaceURI, 'path')
  svg.setAttribute('viewBox', '0 0 24 24')
  svg.setAttribute('class', 'icon')
  path.setAttribute('d', paths[name])
  svg.append(path)
  return svg
}
