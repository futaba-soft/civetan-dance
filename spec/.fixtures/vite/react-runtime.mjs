const React = {
  createElement(type, props, ...children) {
    return {
      type,
      props: {
        ...(props ?? {}),
        ...(children.length ? { children: children.length === 1 ? children[0] : children } : {}),
      },
    }
  },
}

export default React
