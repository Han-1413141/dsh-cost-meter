// Read the resting direction, including CSS transitions on a pseudo-element.
export function disclosureState(locator, pseudo = '::after') {
  return locator.evaluate(async (node, pseudo) => {
    const style = getComputedStyle(node, pseudo)
    const duration = style.transitionDuration
    const transitions = node.getAnimations({ subtree: true }).filter(animation => animation.transitionProperty === 'transform')
    await Promise.all(transitions.map(animation => animation.finished))
    const { a, b } = new DOMMatrix(style.transform)
    return { angle: Math.round(Math.atan2(b, a) * 180 / Math.PI), duration }
  }, pseudo)
}
