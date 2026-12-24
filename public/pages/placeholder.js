export function placeholder(message = '功能还在搭建') {
  const tip = document.createElement('p');
  tip.className = 'placeholder';
  tip.textContent = message;
  return tip;
}
