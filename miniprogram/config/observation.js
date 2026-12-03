const pictures = [
  {name:'test.jpg',label:'图片一',src:'/assets/observation.jpg'},
  {name:'test1.jpg',label:'图片二',src:''},
  {name:'test2.jpg',label:'图片三',src:''}
];
module.exports = { pictures, pictureName: name => pictures.some(item=>item.name===name) ? name : '' };
