export default function setup() {
  return () => { throw new Error('disposer boom'); };
}
